import { prisma } from "@/lib/prisma";
import { inferSubjectFromName } from "@/lib/knowledge-tags";
import { findParentTagIdForGrade } from "@/lib/tag-recognition";
import { scheduleInitialReview } from "@/lib/learning-engine";
import { calculateGrade } from "@/lib/grade-calculator";
import type { ExamPaperDetail, ExamPaperItemDetail, ExamPaperSummary } from "@/types/api";

export function parseJsonStringArray(raw?: string | null): string[] {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
        return [];
    }
}

export function formatPaperItem(item: {
    id: string;
    paperId: string;
    orderIndex: number;
    itemType: string;
    difficulty: string;
    points: number;
    sourceErrorId: string | null;
    questionText: string;
    answerText: string;
    analysis: string;
    knowledgePoints: string | null;
    targetReason: string | null;
    originalImageUrl: string | null;
    userAnswer: string | null;
    userNotes: string | null;
    isCorrect: boolean | null;
    selfRating: string | null;
    earnedPoints: number | null;
    aiFeedback: string | null;
    savedToErrorId: string | null;
    answeredAt: Date | null;
}): ExamPaperItemDetail {
    return {
        id: item.id,
        paperId: item.paperId,
        orderIndex: item.orderIndex,
        itemType: item.itemType,
        difficulty: item.difficulty,
        points: item.points,
        sourceErrorId: item.sourceErrorId,
        questionText: item.questionText,
        answerText: item.answerText,
        analysis: item.analysis,
        knowledgePoints: parseJsonStringArray(item.knowledgePoints),
        targetReason: item.targetReason,
        originalImageUrl: item.originalImageUrl,
        userAnswer: item.userAnswer,
        userNotes: item.userNotes,
        isCorrect: item.isCorrect,
        selfRating: item.selfRating,
        earnedPoints: item.earnedPoints,
        aiFeedback: item.aiFeedback,
        savedToErrorId: item.savedToErrorId,
        answeredAt: item.answeredAt ? item.answeredAt.toISOString() : null,
    };
}

export function formatPaperSummary(paper: {
    id: string;
    title: string;
    subject: string | null;
    strategy: string;
    status: string;
    targetTags: string | null;
    totalScore: number;
    earnedScore: number | null;
    correctCount: number;
    totalCount: number;
    createdAt: Date;
    completedAt: Date | null;
}): ExamPaperSummary {
    return {
        id: paper.id,
        title: paper.title,
        subject: paper.subject,
        strategy: paper.strategy,
        status: paper.status,
        targetTags: parseJsonStringArray(paper.targetTags),
        totalScore: paper.totalScore,
        earnedScore: paper.earnedScore,
        correctCount: paper.correctCount,
        totalCount: paper.totalCount,
        createdAt: paper.createdAt.toISOString(),
        completedAt: paper.completedAt ? paper.completedAt.toISOString() : null,
    };
}

export function formatPaperDetail(
    paper: Parameters<typeof formatPaperSummary>[0] & {
        subjectId: string | null;
        items: Parameters<typeof formatPaperItem>[0][];
    }
): ExamPaperDetail {
    return {
        ...formatPaperSummary(paper),
        subjectId: paper.subjectId,
        items: [...paper.items]
            .sort((a, b) => a.orderIndex - b.orderIndex)
            .map(formatPaperItem),
    };
}

/** 简单的答案规范化对比（用于非 AI 批改时的快速兜底） */
export function simpleMatchAnswer(userAnswer: string, standardAnswer: string): boolean {
    const norm = (s: string) => s.trim().toLowerCase().replace(/[\s.,;!?。，；！？$]/g, '');
    const u = norm(userAnswer);
    const c = norm(standardAnswer);
    if (!u || !c) return false;
    if (u === c) return true;
    if (/^[a-d]$/.test(u) && c.startsWith(u)) return true;
    return false;
}

/** 将试卷中做错的题目一键收入用户的错题本（幂等：已保存则直接返回原 ID） */
export async function savePaperItemToWrongNotebook(params: {
    userId: string;
    paper: { id: string; title: string; subject: string | null; subjectId: string | null };
    item: {
        id: string;
        questionText: string;
        answerText: string;
        analysis: string;
        knowledgePoints: string | null;
        originalImageUrl: string | null;
        userAnswer: string | null;
        userNotes: string | null;
        aiFeedback: string | null;
        savedToErrorId: string | null;
    };
}): Promise<string> {
    if (params.item.savedToErrorId) {
        return params.item.savedToErrorId;
    }

    const user = await prisma.user.findUnique({
        where: { id: params.userId },
        select: { id: true, educationStage: true, enrollmentYear: true },
    });

    // 确定目标错题本
    let targetSubjectId = params.paper.subjectId || undefined;
    let targetSubjectName = params.paper.subject || undefined;
    if (!targetSubjectId && targetSubjectName) {
        const matched = await prisma.subject.findFirst({
            where: { userId: params.userId, name: targetSubjectName },
            select: { id: true, name: true },
        });
        if (matched) {
            targetSubjectId = matched.id;
            targetSubjectName = matched.name;
        }
    }
    if (!targetSubjectId) {
        const firstSubject = await prisma.subject.findFirst({
            where: { userId: params.userId },
            orderBy: { createdAt: 'asc' },
            select: { id: true, name: true },
        });
        if (firstSubject) {
            targetSubjectId = firstSubject.id;
            targetSubjectName = firstSubject.name;
        }
    }

    const gradeSemester = user?.educationStage && user?.enrollmentYear
        ? calculateGrade(user.educationStage, user.enrollmentYear)
        : undefined;
    const tagNames = parseJsonStringArray(params.item.knowledgePoints);
    const subjectKey = inferSubjectFromName(targetSubjectName ?? null) || 'other';

    const tagConnections: { id: string }[] = [];
    for (const tagName of tagNames) {
        let tag = await prisma.knowledgeTag.findFirst({
            where: {
                name: tagName,
                OR: [{ isSystem: true }, { userId: params.userId }],
            },
        });
        if (!tag) {
            const parentId = await findParentTagIdForGrade(gradeSemester, subjectKey);
            tag = await prisma.knowledgeTag.create({
                data: {
                    name: tagName,
                    subject: subjectKey,
                    isSystem: false,
                    userId: params.userId,
                    parentId,
                },
            });
        }
        tagConnections.push({ id: tag.id });
    }

    const created = await prisma.errorItem.create({
        data: {
            userId: params.userId,
            subjectId: targetSubjectId,
            originalImageUrl: params.item.originalImageUrl || '',
            questionText: params.item.questionText,
            answerText: params.item.answerText,
            analysis: params.item.analysis,
            wrongAnswerText: params.item.userAnswer || null,
            mistakeAnalysis: params.item.aiFeedback || null,
            mistakeStatus: params.item.userAnswer?.trim() ? 'wrong_attempt' : 'not_attempted',
            knowledgePoints: JSON.stringify(tagNames),
            source: `AI 试卷：${params.paper.title}`,
            userNotes: params.item.userNotes || null,
            gradeSemester,
            masteryLevel: 0,
            tags: tagConnections.length > 0 ? { connect: tagConnections } : undefined,
        },
    });

    await prisma.examPaperItem.update({
        where: { id: params.item.id },
        data: { savedToErrorId: created.id },
    });

    await scheduleInitialReview(created.id);
    return created.id;
}
