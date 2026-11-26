import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { forbidden, internalError, notFound, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { formatPaperDetail } from "@/lib/paper-helpers";

const logger = createLogger('api:papers:id');

async function resolveUserId(session: { user?: { id?: string; email?: string | null } } | null): Promise<string | null> {
    if (!session?.user) return null;
    if (session.user.id) return session.user.id;
    if (session.user.email) {
        const user = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
        return user?.id ?? null;
    }
    return null;
}

export async function GET(
    _req: Request,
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
        if (paper.userId !== userId) return forbidden("Not authorized to access this paper");

        return NextResponse.json(formatPaperDetail(paper));
    } catch (error) {
        logger.error({ error, id }, 'Error fetching exam paper');
        return internalError("Failed to fetch exam paper");
    }
}

export async function PATCH(
    req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = await resolveUserId(session);
    if (!userId) return unauthorized("Authentication required");

    try {
        const existing = await prisma.examPaper.findUnique({ where: { id }, select: { id: true, userId: true } });
        if (!existing) return notFound("Paper not found");
        if (existing.userId !== userId) return forbidden("Not authorized to update this paper");

        const body = await req.json();
        const { title, status, itemId, userAnswer, userNotes } = body;

        if (itemId) {
            await prisma.examPaperItem.updateMany({
                where: { id: itemId, paperId: id },
                data: {
                    ...(userAnswer !== undefined ? { userAnswer } : {}),
                    ...(userNotes !== undefined ? { userNotes } : {}),
                },
            });
        }

        if (title !== undefined || status !== undefined) {
            await prisma.examPaper.update({
                where: { id },
                data: {
                    ...(typeof title === 'string' && title.trim() ? { title: title.trim() } : {}),
                    ...(status === 'draft' || status === 'in_progress' || status === 'completed' ? { status } : {}),
                },
            });
        }

        const updated = await prisma.examPaper.findUnique({
            where: { id },
            include: { items: { orderBy: { orderIndex: 'asc' } } },
        });
        if (!updated) return notFound("Paper not found");

        return NextResponse.json(formatPaperDetail(updated));
    } catch (error) {
        logger.error({ error, id }, 'Error updating exam paper');
        return internalError("Failed to update exam paper");
    }
}

export async function DELETE(
    _req: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    const userId = await resolveUserId(session);
    if (!userId) return unauthorized("Authentication required");

    try {
        const existing = await prisma.examPaper.findUnique({ where: { id }, select: { id: true, userId: true } });
        if (!existing) return notFound("Paper not found");
        if (existing.userId !== userId) return forbidden("Not authorized to delete this paper");

        await prisma.examPaper.delete({ where: { id } });
        return NextResponse.json({ success: true });
    } catch (error) {
        logger.error({ error, id }, 'Error deleting exam paper');
        return internalError("Failed to delete exam paper");
    }
}
