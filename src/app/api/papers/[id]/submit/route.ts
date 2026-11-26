import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { recordLearningOutcome } from "@/lib/learning-engine";
import {
    formatPaperDetail,
    parseJsonStringArray,
    savePaperItemToWrongNotebook,
    simpleMatchAnswer,
} from "@/lib/paper-helpers";
import type { SelfRating } from "@/lib/scheduler";
import type { LearningOutcomeUpdate, SubmitPaperRequest } from "@/types/api";

const logger = createLogger('api:papers:submit');

async function resolveUserId(session: { user?: { id?: string; email?: string | null } } | null): Promise<string | null> {
    if (!session?.user) return null;
    if (session.user.id) return session.user.id;
    if (session.user.email) {
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        return user?.id ?? null;
    }
    return null;
}

export async function POST(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = await resolveUserId(session);
    if (!userId) return unauthorized("Authentication required");

    try {
        const paper = await prisma.examPaper.findUnique({
            where: { id },
            include: { items: { orderBy: { orderIndex: 'asc' } } },
        });
        if (!paper) return notFound("Paper not found");
        if (paper.userId !== userId) return forbidden("Not authorized to submit this paper");

        const body = (await req.json()) as SubmitPaperRequest;
        const answers = Array.isArray(body.answers) ? body.answers : [];
        const answerMap = new Map(answers.map((a) => [a.itemId, a]));
        const useAiGrading = Boolean(body.useAiGrading);
        const autoSaveWrong = Boolean(body.autoSaveWrongToNotebook);
        const completePaper = body.completePaper !== false;
        const language: 'zh' | 'en' = body.language === 'en' ? 'en' : 'zh';

        const aiService = useAiGrading ? getAIService() : null;
        const learningUpdates: LearningOutcomeUpdate[] = [];
        const savedErrorIds: string[] = [];

        for (const item of paper.items) {
            const sub = answerMap.get(item.id);
            if (!sub && !completePaper) continue;

            const userAnswer = sub?.userAnswer !== undefined ? sub.userAnswer : (item.userAnswer || '');
            const userNotes = sub?.userNotes !== undefined ? sub.userNotes : (item.userNotes || '');
            const selfRating: SelfRating | null =
                sub?.selfRating === 'mastered' || sub?.selfRating === 'partial' || sub?.selfRating === 'still_confused'
                    ? sub.selfRating
                    : null;

            let isCorrect = false;
            let aiScore: number | null = null;
            let aiFeedback: string | null = item.aiFeedback;

            if (selfRating) {
                isCorrect = selfRating === 'mastered';
                aiScore = selfRating === 'mastered' ? 100 : selfRating === 'partial' ? 60 : 0;
            } else if (userAnswer.trim()) {
                if (aiService) {
                    try {
                        const graded = await aiService.gradePracticeAnswer({
                            questionText: item.questionText,
                            standardAnswer: item.answerText,
                            analysis: item.analysis,
                            userAnswer,
                            userNotes: userNotes || undefined,
                            knowledgePoints: parseJsonStringArray(item.knowledgePoints),
                            language,
                        });
                        isCorrect = graded.isCorrect;
                        aiScore = graded.score;
                        aiFeedback = [graded.feedback, graded.errorStep, graded.suggestion]
                            .filter((s) => s && s.trim())
                            .join('\n');
                    } catch (err) {
                        logger.warn({ err, itemId: item.id }, 'AI grading failed for paper item, falling back to text match');
                        isCorrect = simpleMatchAnswer(userAnswer, item.answerText);
                        aiScore = isCorrect ? 100 : 0;
                    }
                } else {
                    isCorrect = simpleMatchAnswer(userAnswer, item.answerText);
                    aiScore = isCorrect ? 100 : 0;
                }
            } else {
                isCorrect = false;
                aiScore = 0;
            }

            const earnedPoints = aiScore !== null
                ? Math.round((item.points * aiScore) / 100)
                : isCorrect
                    ? item.points
                    : 0;

            await prisma.examPaperItem.update({
                where: { id: item.id },
                data: {
                    userAnswer,
                    userNotes,
                    isCorrect,
                    selfRating,
                    earnedPoints,
                    aiFeedback,
                    answeredAt: new Date(),
                },
            });

            // 写入练习记录，反哺学情统计与知识画像
            if (typeof prisma.practiceRecord?.create === 'function') {
                await prisma.practiceRecord.create({
                    data: {
                        userId,
                        errorItemId: item.sourceErrorId || null,
                        subject: paper.subject || '其他',
                        difficulty: item.difficulty,
                        isCorrect,
                        selfRating,
                        aiScore,
                        aiFeedback,
                        questionText: item.questionText,
                        answerText: item.answerText,
                        analysis: item.analysis,
                        userAnswer,
                        userNotes,
                        knowledgePoints: item.knowledgePoints,
                        sourceType: 'paper',
                        examPaperItemId: item.id,
                    },
                });
            }

            // 关联原错题的掌握度与遗忘曲线自动更新
            if (item.sourceErrorId) {
                const outcome = await recordLearningOutcome({
                    userId,
                    errorItemId: item.sourceErrorId,
                    isCorrect,
                    selfRating,
                    difficulty: item.difficulty,
                });
                if (outcome) learningUpdates.push(outcome);
            }

            // 做错的新变式题 / 综合拔高题自动收入错题本
            if (autoSaveWrong && !isCorrect && item.itemType !== 'review_original' && !item.savedToErrorId) {
                try {
                    const newErrorId = await savePaperItemToWrongNotebook({
                        userId,
                        paper,
                        item: {
                            ...item,
                            userAnswer,
                            userNotes,
                            aiFeedback,
                        },
                    });
                    savedErrorIds.push(newErrorId);
                } catch (err) {
                    logger.warn({ err, itemId: item.id }, 'Auto-save missed paper item failed (non-fatal)');
                }
            }
        }

        // 重新汇总试卷得分与状态
        const refreshedItems = await prisma.examPaperItem.findMany({
            where: { paperId: id },
            orderBy: { orderIndex: 'asc' },
        });
        const earnedScore = refreshedItems.reduce((sum, it) => sum + (it.earnedPoints || 0), 0);
        const correctCount = refreshedItems.filter((it) => it.isCorrect === true).length;

        const updatedPaper = await prisma.examPaper.update({
            where: { id },
            data: {
                earnedScore,
                correctCount,
                status: completePaper ? 'completed' : 'in_progress',
                ...(completePaper ? { completedAt: new Date() } : {}),
            },
            include: { items: { orderBy: { orderIndex: 'asc' } } },
        });

        return NextResponse.json({
            paper: formatPaperDetail(updatedPaper),
            learningUpdates,
            savedErrorIds,
        });
    } catch (error) {
        logger.error({ error, id }, 'Error submitting exam paper');
        return internalError("Failed to submit exam paper");
    }
}
