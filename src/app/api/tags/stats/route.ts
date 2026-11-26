import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { unauthorized, internalError } from "@/lib/api-errors";
import { extractItemTags } from "@/lib/learning-engine";

const logger = createLogger('api:tags:stats');

export const dynamic = "force-dynamic";

/**
 * GET /api/tags/stats
 * 获取标签使用频率统计（仅限当前用户的数据，优先读取关联 tags 并兼容旧字段）
 */
export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
        return unauthorized("Authentication required");
    }

    try {
        const user = await prisma.user.findUnique({
            where: { email: session.user.email },
            select: { id: true },
        });

        if (!user) {
            return unauthorized("Authentication required");
        }

        const errorItems = await prisma.errorItem.findMany({
            where: { userId: user.id },
            select: {
                knowledgePoints: true,
                tags: { select: { name: true } },
            },
        });

        const tagStats: Record<string, number> = {};
        errorItems.forEach((item) => {
            const tags = extractItemTags(item);
            tags.forEach((tag) => {
                tagStats[tag] = (tagStats[tag] || 0) + 1;
            });
        });

        const sortedStats = Object.entries(tagStats)
            .map(([tag, count]) => ({ tag, count }))
            .sort((a, b) => b.count - a.count);

        return NextResponse.json({
            stats: sortedStats,
            total: errorItems.length,
            uniqueTags: sortedStats.length,
        });
    } catch (error) {
        logger.error({ error }, 'Error getting tag stats');
        return internalError("Failed to get tag statistics");
    }
}
