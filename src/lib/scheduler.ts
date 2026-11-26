import { addDays } from "date-fns";

// Ebbinghaus intervals in days: 1, 2, 4, 7, 15, 30
export const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30];

export type SelfRating = 'mastered' | 'partial' | 'still_confused';

export function calculateNextReviewDate(currentStage: number): Date {
    const interval = REVIEW_INTERVALS[currentStage] || 30; // Default to 30 if stage exceeds
    return addDays(new Date(), interval);
}

export function getReviewStageDescription(stage: number): string {
    switch (stage) {
        case 0: return "First Review (1 day)";
        case 1: return "Second Review (2 days)";
        case 2: return "Third Review (4 days)";
        case 3: return "Fourth Review (7 days)";
        case 4: return "Fifth Review (15 days)";
        default: return "Maintenance Review (30 days)";
    }
}

/**
 * 自适应复习调度：
 * - 答错 / 仍然不会：阶段重置为 0，1 天后复习
 * - 基本会但有疏漏：阶段不前进（至少 0），1~2 天后复习
 * - 答对 / 完全掌握：阶段 +1，按艾宾浩斯间隔拉长
 *
 * @param completedCorrectCount 此前已连续答对的次数（即当前阶段）
 */
export function calculateAdaptiveNextReviewDate(
    completedCorrectCount: number,
    isCorrect: boolean,
    selfRating?: SelfRating | null,
    fromDate: Date = new Date()
): { nextStage: number; nextDate: Date; intervalDays: number } {
    const current = Math.max(0, Math.floor(completedCorrectCount || 0));
    let nextStage: number;

    if (!isCorrect || selfRating === 'still_confused') {
        nextStage = 0;
    } else if (selfRating === 'partial') {
        nextStage = Math.min(current, 1);
    } else {
        nextStage = Math.min(current + 1, REVIEW_INTERVALS.length - 1);
    }

    const intervalDays = REVIEW_INTERVALS[nextStage] ?? 30;
    return { nextStage, nextDate: addDays(fromDate, intervalDays), intervalDays };
}

/**
 * 根据一次练习结果计算新的掌握等级：0 待复习 / 1 巩固中 / 2 已掌握
 */
export function computeNextMasteryLevel(
    currentLevel: number,
    consecutiveCorrectCount: number,
    isCorrect: boolean,
    selfRating?: SelfRating | null,
    difficulty?: string | null
): number {
    if (!isCorrect || selfRating === 'still_confused') return 0;
    if (selfRating === 'partial') return 1;

    const harder = difficulty === 'medium' || difficulty === 'hard' || difficulty === 'harder';
    if (selfRating === 'mastered' || consecutiveCorrectCount >= 2 || (currentLevel >= 1 && harder)) {
        return 2;
    }
    return 1;
}
