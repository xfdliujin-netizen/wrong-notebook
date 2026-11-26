import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "next-auth";
import { getAIService } from "@/lib/ai";
import { notFound, internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { buildLearningContextForErrorItem, extractItemTags } from "@/lib/learning-engine";
import type { DifficultyLevel } from "@/lib/ai/types";

const logger = createLogger('api:practice:generate');

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
        return unauthorized("Authentication required");
    }

    try {
        const { errorItemId, language, difficulty } = await req.json();

        // 越权（IDOR）防护：必须限定在本人错题范围内。
        const currentUser = session.user.email
            ? await prisma.user.findUnique({
                where: { email: session.user.email },
                select: { id: true },
            })
            : null;

        if (!currentUser) {
            return unauthorized("Authentication required");
        }

        const errorItemWithSubject = await prisma.errorItem.findUnique({
            where: { id: errorItemId },
            include: { subject: true, tags: true },
        });

        if (!errorItemWithSubject || errorItemWithSubject.userId !== currentUser.id) {
            return notFound("Item not found");
        }

        // 优先使用关联的 KnowledgeTag，兼容回退到旧的 knowledgePoints JSON 字段
        const tags = extractItemTags(errorItemWithSubject);
        const requestedDifficulty: DifficultyLevel =
            difficulty === 'easy' || difficulty === 'medium' || difficulty === 'hard' || difficulty === 'harder'
                ? difficulty
                : 'medium';

        // 聚合该错题的错因、历史同类错因、掌握度与防重复题目
        const { learningContext, adaptiveMeta } = await buildLearningContextForErrorItem(
            currentUser.id,
            errorItemWithSubject,
            requestedDifficulty
        );

        const aiService = getAIService();
        const similarQuestion = learningContext
            ? await aiService.generateSimilarQuestion(
                errorItemWithSubject.questionText || "",
                tags,
                language,
                requestedDifficulty,
                errorItemWithSubject.gradeSemester,
                learningContext
            )
            : await aiService.generateSimilarQuestion(
                errorItemWithSubject.questionText || "",
                tags,
                language,
                requestedDifficulty,
                errorItemWithSubject.gradeSemester
            );

        // Inject the subject from the database with type safety
        const validSubjects = ["数学", "物理", "化学", "生物", "英语", "语文", "历史", "地理", "政治", "其他"] as const;
        const subjectName = errorItemWithSubject.subject?.name || "其他";
        similarQuestion.subject = (validSubjects as readonly string[]).includes(subjectName)
            ? (subjectName as typeof validSubjects[number])
            : "其他";

        return NextResponse.json({
            ...similarQuestion,
            adaptiveMeta,
        });
    } catch (error) {
        logger.error({ error }, 'Error generating practice');
        const errorMessage = error instanceof Error ? error.message : "Failed to generate practice question";
        return internalError(errorMessage);
    }
}
