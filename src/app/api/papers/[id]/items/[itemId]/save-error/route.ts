import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { savePaperItemToWrongNotebook } from "@/lib/paper-helpers";

const logger = createLogger('api:papers:save-error');

export async function POST(
    _req: Request,
    { params }: { params: Promise<{ id: string; itemId: string }> }
) {
    const { id, itemId } = await params;
    const session = await getServerSession(authOptions);
    if (!session?.user) return unauthorized("Authentication required");

    let userId = (session.user as { id?: string }).id;
    if (!userId && session.user.email) {
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        userId = user?.id;
    }
    if (!userId) return unauthorized("Authentication required");

    try {
        const paper = await prisma.examPaper.findUnique({
            where: { id },
            select: { id: true, userId: true, title: true, subject: true, subjectId: true },
        });
        if (!paper) return notFound("Paper not found");
        if (paper.userId !== userId) return forbidden("Not authorized");

        const item = await prisma.examPaperItem.findFirst({
            where: { id: itemId, paperId: id },
        });
        if (!item) return notFound("Paper item not found");

        const errorItemId = await savePaperItemToWrongNotebook({
            userId,
            paper,
            item,
        });

        return NextResponse.json({ errorItemId, alreadySaved: Boolean(item.savedToErrorId) });
    } catch (error) {
        logger.error({ error, id, itemId }, 'Error saving paper item to wrong notebook');
        return internalError("Failed to save item to wrong notebook");
    }
}
