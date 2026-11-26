import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { badRequest, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import {
    buildLearningContextForErrorItem,
    extractItemTags,
    getUserLearningProfile,
    planExamPaperBlueprint,
    type PlanCandidate,
} from "@/lib/learning-engine";
import { formatPaperDetail, formatPaperSummary } from "@/lib/paper-helpers";
import type { GeneratePaperRequest, PaperStrategy, PracticeDifficulty } from "@/types/api";

const logger = createLogger('api:papers');
const DAY_MS = 24 * 60 * 60 * 1000;

async function resolveUserId(session: { user?: { id?: string; email?: string | null } } | null): Promise<string | null> {
    if (!session?.user) return null;
    const directId = session.user.id;
    if (directId) return directId;
    if (session.user.email) {
        const user = await prisma.user.findUnique({
            where: { email: session.user.email },
            select: { id: true },
        });
        return user?.id ?? null;
    }
    return null;
}

export async function GET() {
    const session = await getServerSession(authOptions);
    const userId = await resolveUserId(session);
    if (!userId) return unauthorized("Authentication required");

    try {
        const papers = await prisma.examPaper.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 50,
        });
        return NextResponse.json({
            papers: papers.map(formatPaperSummary),
        });
    } catch (error) {
        logger.error({ error }, 'Error listing exam papers');
        return internalError("Failed to fetch exam papers");
    }
}

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    const userId = await resolveUserId(session);
    if (!userId) return unauthorized("Authentication required");

    try {
        const body = (await req.json()) as GeneratePaperRequest;
        const strategy: PaperStrategy =
            body.strategy === 'review_due' || body.strategy === 'weak_points' || body.strategy === 'custom'
                ? body.strategy
                : 'adaptive';
        const language: 'zh' | 'en' = body.language === 'en' ? 'en' : 'zh';
        const count = Math.max(3, Math.min(12, Math.round(body.count || 6)));
        const difficulty: 'adaptive' | PracticeDifficulty =
            body.difficulty === 'easy' || body.difficulty === 'medium' || body.difficulty === 'hard' || body.difficulty === 'harder'
                ? body.difficulty
                : 'adaptive';

        // 1. 拉取用户的错题候选池
        const errorItems = await prisma.errorItem.findMany({
            where: {
                userId,
                ...(body.subjectId ? { subjectId: body.subjectId } : {}),
                ...(strategy === 'custom' && body.errorItemIds && body.errorItemIds.length > 0
                    ? { id: { in: body.errorItemIds } }
                    : {}),
            },
            include: {
                subject: true,
                tags: true,
                reviewSchedules: {
                    where: { completedAt: null },
                    orderBy: { scheduledFor: 'asc' },
                    take: 1,
                },
            },
            orderBy: { createdAt: 'desc' },
            take: 120,
        });

        if (errorItems.length === 0) {
            return badRequest("错题本中暂无可用于组卷的错题，请先录入至少一道错题");
        }

        // 2. 获取学情画像与薄弱知识点排序
        const profile = await getUserLearningProfile(userId, { subjectId: body.subjectId });
        const now = Date.now();
        const itemMap = new Map(errorItems.map((e) => [e.id, e]));

        const candidates: PlanCandidate[] = errorItems.map((item) => {
            const tags = extractItemTags(item);
            let overdueDays: number | null = null;
            const nextSchedule = item.reviewSchedules?.[0];
            if (nextSchedule) {
                const dueTs = new Date(nextSchedule.scheduledFor).getTime();
                if (dueTs <= now) overdueDays = Math.max(0, Math.floor((now - dueTs) / DAY_MS));
            } else if (item.masteryLevel === 0) {
                const legacyDue = new Date(item.createdAt).getTime() + DAY_MS;
                if (legacyDue <= now) overdueDays = Math.max(0, Math.floor((now - legacyDue) / DAY_MS));
            }
            return {
                errorItemId: item.id,
                tags,
                masteryLevel: item.masteryLevel,
                mistakeStatus: item.mistakeStatus,
                overdueDays,
                questionPreview: (item.questionText || '').slice(0, 80),
            };
        });

        const blueprint = planExamPaperBlueprint({
            strategy,
            count,
            mix: body.mix,
            difficulty,
            candidates,
            weakTags: profile.knowledge.map((k) => ({
                tag: k.tag,
                score: k.score,
                weaknessPriority: k.weaknessPriority,
                recommendedDifficulty: k.recommendedDifficulty,
            })),
            selectedIds: body.errorItemIds,
            focusTag: body.tag,
        });

        // 确定试卷学科名称与默认标题
        const subjectCounts = new Map<string, number>();
        errorItems.forEach((e) => {
            const name = e.subject?.name || '综合';
            subjectCounts.set(name, (subjectCounts.get(name) || 0) + 1);
        });
        const dominantSubject = Array.from(subjectCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '综合';
        const strategyNames: Record<PaperStrategy, string> = {
            adaptive: '智能自适应巩固卷',
            review_due: '遗忘曲线复测卷',
            weak_points: body.tag ? `「${body.tag}」靶向突破卷` : '薄弱知识点突破卷',
            custom: '自选错题专项卷',
        };
        const dateStr = new Date().toISOString().slice(5, 10);
        const title = body.title?.trim() || `${dominantSubject} · ${strategyNames[strategy]}（${dateStr}）`;

        // 3. 逐槽生成题目（控制并发为 2，避免触发上游限流）
        const aiService = getAIService();
        const generatedTexts: string[] = [];
        const createdItemsData: Array<{
            orderIndex: number;
            itemType: string;
            difficulty: string;
            points: number;
            sourceErrorId: string | null;
            questionText: string;
            answerText: string;
            analysis: string;
            knowledgePoints: string;
            targetReason: string;
            originalImageUrl: string | null;
        }> = [];

        const buildSlot = async (slot: typeof blueprint[number]) => {
            const sourceItem = slot.sourceErrorId ? itemMap.get(slot.sourceErrorId) : undefined;

            if (slot.itemType === 'review_original' && sourceItem) {
                return {
                    orderIndex: slot.orderIndex,
                    itemType: 'review_original',
                    difficulty: slot.difficulty,
                    points: slot.points,
                    sourceErrorId: sourceItem.id,
                    questionText: sourceItem.questionText || '（请查看原题图片）',
                    answerText: sourceItem.answerText || '（请查看原题解析）',
                    analysis: sourceItem.analysis || '（暂无解析）',
                    knowledgePoints: JSON.stringify(slot.targetTags),
                    targetReason: slot.targetReason,
                    originalImageUrl: sourceItem.originalImageUrl || null,
                };
            }

            if (slot.itemType === 'targeted_variant' && sourceItem) {
                try {
                    const { learningContext } = await buildLearningContextForErrorItem(userId, sourceItem, slot.difficulty);
                    const mergedContext = {
                        ...learningContext,
                        recentPracticedQuestions: [
                            ...(learningContext?.recentPracticedQuestions || []),
                            ...generatedTexts,
                        ].slice(0, 6),
                    };
                    const variant = await aiService.generateSimilarQuestion(
                        sourceItem.questionText || '',
                        slot.targetTags,
                        language,
                        slot.difficulty,
                        sourceItem.gradeSemester,
                        mergedContext
                    );
                    generatedTexts.push(variant.questionText);
                    return {
                        orderIndex: slot.orderIndex,
                        itemType: 'targeted_variant',
                        difficulty: slot.difficulty,
                        points: slot.points,
                        sourceErrorId: sourceItem.id,
                        questionText: variant.questionText,
                        answerText: variant.answerText,
                        analysis: variant.analysis,
                        knowledgePoints: JSON.stringify(
                            variant.knowledgePoints && variant.knowledgePoints.length > 0
                                ? variant.knowledgePoints
                                : slot.targetTags
                        ),
                        targetReason: slot.targetReason,
                        originalImageUrl: null,
                    };
                } catch (err) {
                    logger.warn({ err, slotIndex: slot.orderIndex }, 'Variant generation failed, falling back to original item');
                    return {
                        orderIndex: slot.orderIndex,
                        itemType: 'review_original',
                        difficulty: slot.difficulty,
                        points: slot.points,
                        sourceErrorId: sourceItem.id,
                        questionText: sourceItem.questionText || '（请查看原题图片）',
                        answerText: sourceItem.answerText || '（请查看原题解析）',
                        analysis: sourceItem.analysis || '（暂无解析）',
                        knowledgePoints: JSON.stringify(slot.targetTags),
                        targetReason: `${slot.targetReason}（变式生成超时，已回退原题重测）`,
                        originalImageUrl: sourceItem.originalImageUrl || null,
                    };
                }
            }

            // challenge_synthesis
            const sampleQuestions = errorItems
                .filter((e) => extractItemTags(e).some((t) => slot.targetTags.includes(t)))
                .slice(0, 3)
                .map((e) => e.questionText || '')
                .filter(Boolean);
            const targetGrade = errorItems.find((e) => e.gradeSemester)?.gradeSemester || null;
            const synthesis = await aiService.generateSynthesisQuestion({
                subject: dominantSubject,
                knowledgePoints: slot.targetTags.length > 0 ? slot.targetTags : [dominantSubject],
                difficulty: slot.difficulty,
                language,
                gradeSemester: targetGrade,
                weaknessSummary: profile.weakTags.length > 0
                    ? `薄弱知识点：${profile.weakTags.join('、')}（整体掌握度 ${profile.overallMastery}%）`
                    : undefined,
                recurringMistakes: profile.recurringMistakes,
                sampleQuestions,
                avoidQuestions: generatedTexts.slice(-5),
            });
            generatedTexts.push(synthesis.questionText);
            return {
                orderIndex: slot.orderIndex,
                itemType: 'challenge_synthesis',
                difficulty: slot.difficulty,
                points: slot.points,
                sourceErrorId: null,
                questionText: synthesis.questionText,
                answerText: synthesis.answerText,
                analysis: synthesis.analysis,
                knowledgePoints: JSON.stringify(
                    synthesis.knowledgePoints && synthesis.knowledgePoints.length > 0
                        ? synthesis.knowledgePoints
                        : slot.targetTags
                ),
                targetReason: slot.targetReason,
                originalImageUrl: null,
            };
        };

        // 并发批次大小为 2
        for (let i = 0; i < blueprint.length; i += 2) {
            const batch = blueprint.slice(i, i + 2);
            const results = await Promise.all(batch.map(buildSlot));
            createdItemsData.push(...results);
        }

        const allTargetTags = Array.from(
            new Set(blueprint.flatMap((s) => s.targetTags))
        ).slice(0, 10);

        const paper = await prisma.examPaper.create({
            data: {
                userId,
                title,
                subject: dominantSubject,
                subjectId: body.subjectId || null,
                strategy,
                status: 'in_progress',
                targetTags: JSON.stringify(allTargetTags),
                profileSnapshot: JSON.stringify({
                    overallMastery: profile.overallMastery,
                    dueReviewCount: profile.dueReviewCount,
                    weakTags: profile.weakTags,
                }),
                totalScore: createdItemsData.reduce((sum, item) => sum + item.points, 0),
                totalCount: createdItemsData.length,
                items: {
                    create: createdItemsData,
                },
            },
            include: {
                items: {
                    orderBy: { orderIndex: 'asc' },
                },
            },
        });

        return NextResponse.json(formatPaperDetail(paper), { status: 201 });
    } catch (error) {
        logger.error({ error }, 'Error generating exam paper');
        const message = error instanceof Error ? error.message : "Failed to generate exam paper";
        return internalError(message);
    }
}
