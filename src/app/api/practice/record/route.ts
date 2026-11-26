import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { unauthorized, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { recordLearningOutcome } from "@/lib/learning-engine";
import type { SelfRating } from "@/lib/scheduler";

const logger = createLogger('api:practice:record');

const VALID_SELF_RATINGS: SelfRating[] = ['mastered', 'partial', 'still_confused'];

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);

    if (!session || !session.user) {
        return unauthorized();
    }

    try {
        const body = await req.json();
        const {
            subject,
            difficulty,
            isCorrect,
            errorItemId,
            selfRating,
            aiScore,
            aiFeedback,
            questionText,
            answerText,
            analysis,
            userAnswer,
            userNotes,
            knowledgePoints,
            sourceType,
            examPaperItemId,
        } = body;

        const userId = (session.user as { id?: string }).id;
        if (!userId) {
            return unauthorized();
        }

        const normalizedRating: SelfRating | null = VALID_SELF_RATINGS.includes(selfRating)
            ? selfRating
            : null;
        const normalizedPoints = Array.isArray(knowledgePoints)
            ? JSON.stringify(knowledgePoints.filter((v): v is string => typeof v === 'string'))
            : typeof knowledgePoints === 'string'
                ? knowledgePoints
                : undefined;

        const hasRichFields = Boolean(
            errorItemId ||
            normalizedRating ||
            aiScore !== undefined ||
            aiFeedback ||
            questionText ||
            answerText ||
            analysis ||
            userAnswer ||
            userNotes ||
            normalizedPoints ||
            sourceType ||
            examPaperItemId
        );

        // 校验 errorItemId 归属，防止越权写入他人错题的练习记录
        let verifiedErrorItemId: string | undefined;
        if (errorItemId && typeof prisma.errorItem?.findFirst === 'function') {
            const owned = await prisma.errorItem.findFirst({
                where: { id: errorItemId, userId },
                select: { id: true },
            });
            if (owned) verifiedErrorItemId = owned.id;
        }

        const record = await prisma.practiceRecord.create({
            data: hasRichFields
                ? {
                    userId,
                    subject,
                    difficulty,
                    isCorrect,
                    ...(verifiedErrorItemId ? { errorItemId: verifiedErrorItemId } : {}),
                    ...(normalizedRating ? { selfRating: normalizedRating } : {}),
                    ...(typeof aiScore === 'number' ? { aiScore: Math.max(0, Math.min(100, Math.round(aiScore))) } : {}),
                    ...(typeof aiFeedback === 'string' && aiFeedback ? { aiFeedback } : {}),
                    ...(typeof questionText === 'string' && questionText ? { questionText } : {}),
                    ...(typeof answerText === 'string' && answerText ? { answerText } : {}),
                    ...(typeof analysis === 'string' && analysis ? { analysis } : {}),
                    ...(typeof userAnswer === 'string' && userAnswer ? { userAnswer } : {}),
                    ...(typeof userNotes === 'string' && userNotes ? { userNotes } : {}),
                    ...(normalizedPoints ? { knowledgePoints: normalizedPoints } : {}),
                    ...(typeof sourceType === 'string' && sourceType ? { sourceType } : {}),
                    ...(typeof examPaperItemId === 'string' && examPaperItemId ? { examPaperItemId } : {}),
                }
                : {
                    userId,
                    subject,
                    difficulty,
                    isCorrect,
                },
        });

        let learningUpdate = null;
        if (verifiedErrorItemId) {
            learningUpdate = await recordLearningOutcome({
                userId,
                errorItemId: verifiedErrorItemId,
                isCorrect: Boolean(isCorrect),
                selfRating: normalizedRating,
                difficulty,
            });
        }

        return NextResponse.json(learningUpdate ? { ...record, learningUpdate } : record);
    } catch (error) {
        logger.error({ error }, 'Error saving practice record');
        return internalError("Failed to save record");
    }
}
