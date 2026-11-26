import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { internalError, unauthorized } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getUserLearningProfile } from "@/lib/learning-engine";

const logger = createLogger('api:learning:profile');

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
        return unauthorized("Authentication required");
    }

    try {
        let userId = (session.user as { id?: string }).id;
        if (!userId && session.user.email) {
            const user = await prisma.user.findUnique({
                where: { email: session.user.email },
                select: { id: true },
            });
            userId = user?.id;
        }
        if (!userId) {
            return unauthorized("Authentication required");
        }

        const { searchParams } = new URL(req.url);
        const subjectId = searchParams.get("subjectId") || undefined;

        const profile = await getUserLearningProfile(userId, { subjectId });
        return NextResponse.json(profile);
    } catch (error) {
        logger.error({ error }, 'Error fetching learning profile');
        return internalError("Failed to fetch learning profile");
    }
}
