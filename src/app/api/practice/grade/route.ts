import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getAIService } from "@/lib/ai";
import { badRequest, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger('api:practice:grade');

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
        return unauthorized("Authentication required");
    }

    try {
        const body = await req.json();
        const {
            questionText,
            standardAnswer,
            analysis,
            userAnswer,
            userNotes,
            knowledgePoints,
            language,
        } = body;

        if (!questionText?.trim() || !standardAnswer?.trim() || !userAnswer?.trim()) {
            return badRequest("questionText, standardAnswer, and userAnswer are required");
        }

        const aiService = getAIService();
        const result = await aiService.gradePracticeAnswer({
            questionText: String(questionText),
            standardAnswer: String(standardAnswer),
            analysis: String(analysis || ""),
            userAnswer: String(userAnswer),
            userNotes: typeof userNotes === 'string' ? userNotes : undefined,
            knowledgePoints: Array.isArray(knowledgePoints)
                ? knowledgePoints.filter((v): v is string => typeof v === 'string')
                : undefined,
            language: language === 'en' ? 'en' : 'zh',
        });

        return NextResponse.json(result);
    } catch (error) {
        logger.error({ error }, 'Error grading practice answer');
        const message = error instanceof Error ? error.message : "Failed to grade answer";
        return internalError(message);
    }
}
