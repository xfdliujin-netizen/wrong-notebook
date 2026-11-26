/**
 * 自学习闭环引擎
 *
 * - 纯函数部分（无数据库依赖，便于单测）：标签提取、掌握度评分、相似题学习画像、智能组卷蓝图
 * - 数据库编排部分：学情画像、自适应出题上下文、练习结果回写（掌握等级 + 复习计划）
 *
 * 数据库编排函数会防御性地检查 Prisma delegate 是否存在，
 * 以便在只 mock 了部分模型的集成测试中保持非致命。
 */
import { prisma } from '@/lib/prisma';
import { createLogger } from '@/lib/logger';
import {
    calculateAdaptiveNextReviewDate,
    calculateNextReviewDate,
    computeNextMasteryLevel,
    type SelfRating,
} from '@/lib/scheduler';
import type { SimilarQuestionLearningContext } from '@/lib/ai/types';
import type {
    AdaptivePracticeMeta,
    DueReviewItem,
    KnowledgeMasteryItem,
    LearningOutcomeUpdate,
    LearningProfileData,
    PaperItemType,
    PaperStrategy,
    PracticeDifficulty,
} from '@/types/api';

const logger = createLogger('learning-engine');

const DAY_MS = 24 * 60 * 60 * 1000;
const DIFFICULTY_ORDER: PracticeDifficulty[] = ['easy', 'medium', 'hard', 'harder'];

// ============================================================
//  纯函数
// ============================================================

/** 提取错题的知识点标签：优先使用关联标签，回退到旧的 JSON 字段 */
export function extractItemTags(item: {
    tags?: Array<{ name: string }> | null;
    knowledgePoints?: string | null;
}): string[] {
    const result: string[] = [];
    const push = (name: unknown) => {
        if (typeof name !== 'string') return;
        const trimmed = name.trim();
        if (trimmed && !result.includes(trimmed)) result.push(trimmed);
    };

    if (item.tags && item.tags.length > 0) {
        item.tags.forEach((t) => push(t?.name));
    }
    if (result.length === 0 && item.knowledgePoints) {
        try {
            const parsed = JSON.parse(item.knowledgePoints);
            if (Array.isArray(parsed)) parsed.forEach(push);
        } catch {
            // 旧数据格式不合法时忽略
        }
    }
    return result;
}

export interface MasteryScoreInput {
    errorCount: number;
    masteredCount: number;
    reviewingCount?: number;
    practiceTotal?: number;
    practiceCorrect?: number;
    overdueCount?: number;
}

export interface MasteryScoreResult {
    score: number;
    level: 'weak' | 'developing' | 'proficient';
    weaknessPriority: number;
    recommendedDifficulty: PracticeDifficulty;
}

/** 计算某个知识点的掌握度（0-100）、薄弱优先级与推荐难度 */
export function computeKnowledgeMasteryScore(input: MasteryScoreInput): MasteryScoreResult {
    const errorCount = Math.max(0, input.errorCount || 0);
    const mastered = Math.max(0, input.masteredCount || 0);
    const reviewing = Math.max(0, input.reviewingCount || 0);
    const practiceTotal = Math.max(0, input.practiceTotal || 0);
    const practiceCorrect = Math.min(practiceTotal, Math.max(0, input.practiceCorrect || 0));
    const overdue = Math.max(0, input.overdueCount || 0);

    const itemRatio = errorCount > 0 ? Math.min(1, (mastered + reviewing * 0.5) / errorCount) : 0.5;
    const accuracy = practiceTotal > 0 ? practiceCorrect / practiceTotal : null;

    let score: number;
    if (accuracy === null) {
        score = itemRatio * 100;
    } else {
        const weight = (Math.min(practiceTotal, 6) / 6) * 0.6;
        score = (1 - weight) * itemRatio * 100 + weight * accuracy * 100;
    }
    score -= Math.min(15, overdue * 5);
    score = Math.max(0, Math.min(100, Math.round(score)));

    const level: MasteryScoreResult['level'] = score < 40 ? 'weak' : score < 70 ? 'developing' : 'proficient';
    const weaknessPriority = Math.round((100 - score) + errorCount * 2 + overdue * 3);

    let recommendedDifficulty: PracticeDifficulty;
    if (level === 'weak') recommendedDifficulty = 'easy';
    else if (level === 'developing') recommendedDifficulty = 'medium';
    else if (accuracy !== null && accuracy >= 0.9 && practiceTotal >= 4) recommendedDifficulty = 'harder';
    else recommendedDifficulty = 'hard';

    return { score, level, weaknessPriority, recommendedDifficulty };
}

export interface SimilarContextInput {
    mistakeStatus?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    userNotes?: string | null;
    tagMastery?: Array<{ tag: string; score: number; errorCount: number }>;
    recurringMistakePatterns?: string[];
    recentPracticedQuestions?: string[];
    practiceTotal?: number;
    practiceCorrect?: number;
}

/** 构造相似题生成所需的学习画像；没有任何有效信号时返回 undefined */
export function buildSimilarLearningContext(input: SimilarContextInput): SimilarQuestionLearningContext | undefined {
    const clean = (s?: string | null) => (s && s.trim() ? s.trim() : null);
    const status = input.mistakeStatus === 'wrong_attempt' || input.mistakeStatus === 'not_attempted'
        ? input.mistakeStatus
        : null;
    const wrong = clean(input.wrongAnswerText);
    const analysis = clean(input.mistakeAnalysis);
    const notes = clean(input.userNotes);
    const mastery = (input.tagMastery || []).filter((m) => m.tag);
    const masterySummary = mastery.length > 0
        ? mastery.map((m) => `${m.tag}（掌握度 ${m.score}%，错题 ${m.errorCount} 道）`).join('；')
        : null;
    const recurring = (input.recurringMistakePatterns || []).map((s) => s.trim()).filter(Boolean);
    const recent = (input.recentPracticedQuestions || []).map((s) => s.trim()).filter(Boolean);
    const total = input.practiceTotal || 0;
    const accuracySummary = total > 0
        ? `近期共练习 ${total} 次，答对 ${Math.min(total, input.practiceCorrect || 0)} 次`
        : null;

    const hasSignal = status || wrong || analysis || notes || masterySummary
        || recurring.length > 0 || recent.length > 0 || accuracySummary;
    if (!hasSignal) return undefined;

    return {
        mistakeStatus: status,
        wrongAnswerText: wrong,
        mistakeAnalysis: analysis,
        userNotes: notes,
        tagMasterySummary: masterySummary,
        recurringMistakePatterns: recurring,
        recentPracticedQuestions: recent,
        practiceAccuracySummary: accuracySummary,
    };
}

// ------------------------------------------------------------
//  智能组卷蓝图
// ------------------------------------------------------------

export interface PlanCandidate {
    errorItemId: string;
    tags: string[];
    masteryLevel: number;
    mistakeStatus?: string | null;
    /** 复习到期天数：>0 表示已逾期，0 表示今天到期，null 表示没有复习计划 */
    overdueDays: number | null;
    questionPreview?: string;
}

export interface PlanWeakTag {
    tag: string;
    score: number;
    weaknessPriority: number;
    recommendedDifficulty: PracticeDifficulty;
}

export interface PlanInput {
    strategy: PaperStrategy;
    count?: number;
    mix?: { original: number; variant: number; challenge: number };
    difficulty?: 'adaptive' | PracticeDifficulty;
    candidates: PlanCandidate[];
    weakTags: PlanWeakTag[];
    /** custom 策略：用户勾选的错题 id（保持顺序） */
    selectedIds?: string[];
    /** weak_points 策略：指定聚焦的知识点 */
    focusTag?: string;
}

export interface PlanSlot {
    orderIndex: number;
    itemType: PaperItemType;
    difficulty: PracticeDifficulty;
    points: number;
    sourceErrorId: string | null;
    targetTags: string[];
    targetReason: string;
}

export const DEFAULT_PAPER_MIX = { original: 35, variant: 45, challenge: 20 };

function clampCount(count?: number): number {
    const n = Math.round(Number.isFinite(count as number) ? (count as number) : 8);
    return Math.max(3, Math.min(12, n));
}

function bumpDifficulty(base: PracticeDifficulty, steps: number): PracticeDifficulty {
    const idx = Math.max(0, Math.min(DIFFICULTY_ORDER.length - 1, DIFFICULTY_ORDER.indexOf(base) + steps));
    return DIFFICULTY_ORDER[idx];
}

function allocatePoints(weights: number[], total = 100): number[] {
    if (weights.length === 0) return [];
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const raw = weights.map((w) => (total * w) / sum);
    const points = raw.map((r) => Math.floor(r));
    let remainder = total - points.reduce((a, b) => a + b, 0);
    // 按小数部分从大到小补齐，保证总分恰好为 total
    const order = raw
        .map((r, i) => ({ i, frac: r - Math.floor(r) }))
        .sort((a, b) => b.frac - a.frac || a.i - b.i);
    let k = 0;
    while (remainder > 0) {
        points[order[k % order.length].i] += 1;
        remainder--;
        k++;
    }
    return points;
}

function scoreCandidate(c: PlanCandidate, tagPriority: Map<string, number>, focusTag?: string): number {
    let s = 0;
    if (c.overdueDays !== null) s += 30 + Math.min(c.overdueDays, 30);
    s += c.masteryLevel === 0 ? 25 : c.masteryLevel === 1 ? 10 : 0;
    s += c.mistakeStatus === 'not_attempted' ? 8 : c.mistakeStatus === 'wrong_attempt' ? 6 : 0;
    if (c.tags.length > 0) {
        const avg = c.tags.reduce((acc, t) => acc + (tagPriority.get(t) || 0), 0) / c.tags.length;
        s += avg * 0.3;
    }
    if (focusTag && c.tags.includes(focusTag)) s += 40;
    return s;
}

/** 确定性的混合组卷蓝图：旧错题重测 + 靶向变式 + 综合拔高 */
export function planExamPaperBlueprint(input: PlanInput): PlanSlot[] {
    const count = clampCount(input.count);
    const mix = input.mix && (input.mix.original + input.mix.variant + input.mix.challenge) > 0
        ? input.mix
        : DEFAULT_PAPER_MIX;
    const tagPriority = new Map(input.weakTags.map((w) => [w.tag, w.weaknessPriority]));
    const tagDifficulty = new Map(input.weakTags.map((w) => [w.tag, w.recommendedDifficulty]));

    // 1. 候选错题排序
    let pool = [...input.candidates];
    if (input.strategy === 'custom' && input.selectedIds && input.selectedIds.length > 0) {
        const wanted = new Set(input.selectedIds);
        pool = pool.filter((c) => wanted.has(c.errorItemId));
        pool.sort((a, b) => input.selectedIds!.indexOf(a.errorItemId) - input.selectedIds!.indexOf(b.errorItemId));
    } else {
        if (input.strategy === 'review_due') {
            const due = pool.filter((c) => c.overdueDays !== null);
            if (due.length > 0) pool = due;
        } else if (input.strategy === 'weak_points' && input.focusTag) {
            const focused = pool.filter((c) => c.tags.includes(input.focusTag!));
            if (focused.length > 0) pool = focused;
        }
        const focusTag = input.strategy === 'weak_points' ? input.focusTag : undefined;
        pool.sort((a, b) => {
            const diff = scoreCandidate(b, tagPriority, focusTag) - scoreCandidate(a, tagPriority, focusTag);
            return diff !== 0 ? diff : a.errorItemId.localeCompare(b.errorItemId);
        });
    }

    // 2. 三类题目的数量
    const totalMix = mix.original + mix.variant + mix.challenge;
    let nOriginal = Math.round((count * mix.original) / totalMix);
    let nVariant = Math.round((count * mix.variant) / totalMix);
    if (nOriginal + nVariant > count) nVariant = Math.max(0, count - nOriginal);
    let nChallenge = count - nOriginal - nVariant;

    if (pool.length === 0) {
        nOriginal = 0;
        nVariant = 0;
        nChallenge = count;
    } else {
        // 原题数量不超过错题数；多出的名额转为变式
        if (nOriginal > pool.length) {
            nVariant += nOriginal - pool.length;
            nOriginal = pool.length;
        }
        if (input.strategy === 'review_due' && nOriginal === 0 && count >= 3) {
            // 复测卷至少包含一道原题
            nOriginal = 1;
            nVariant = Math.max(0, nVariant - 1);
        }
    }

    const slots: Array<Omit<PlanSlot, 'orderIndex' | 'points'> & { weight: number }> = [];
    const difficultyFor = (type: PaperItemType, tags: string[]): PracticeDifficulty => {
        const pref = input.difficulty;
        if (pref && pref !== 'adaptive') {
            return type === 'challenge_synthesis' ? bumpDifficulty(pref, 1) : pref;
        }
        if (type === 'review_original') return 'medium';
        const primary = tags.length > 0 ? tagDifficulty.get(tags[0]) : undefined;
        if (type === 'targeted_variant') return primary || 'medium';
        return bumpDifficulty(primary || 'medium', 1) === 'easy' ? 'medium' : bumpDifficulty(primary || 'medium', 1);
    };

    // 3. 原题重测
    for (let i = 0; i < nOriginal; i++) {
        const c = pool[i];
        let reason: string;
        if (c.overdueDays !== null && c.overdueDays > 0) reason = `该错题复习计划已逾期 ${c.overdueDays} 天，按遗忘曲线需要立即重测`;
        else if (c.overdueDays === 0) reason = '该错题今天到期复习，按遗忘曲线安排重测';
        else if (c.masteryLevel === 0) reason = '该错题仍处于「待复习」状态，先检验是否真正掌握';
        else reason = '该错题掌握尚不牢固，安排原题重测巩固';
        slots.push({
            itemType: 'review_original',
            difficulty: difficultyFor('review_original', c.tags),
            sourceErrorId: c.errorItemId,
            targetTags: c.tags,
            targetReason: reason,
            weight: 1,
        });
    }

    // 4. 靶向变式（从原题之后的错题继续取，不够则循环复用）
    for (let i = 0; i < nVariant; i++) {
        const c = pool[(nOriginal + i) % pool.length];
        const weakest = c.tags.find((t) => tagPriority.has(t)) || c.tags[0];
        const reason = weakest
            ? `「${weakest}」是你的薄弱知识点${c.mistakeStatus === 'not_attempted' ? '（原题不会做）' : c.mistakeStatus === 'wrong_attempt' ? '（原题做错）' : ''}，针对错因生成变式题`
            : '针对该错题的错因生成变式题，检验是否真正掌握';
        slots.push({
            itemType: 'targeted_variant',
            difficulty: difficultyFor('targeted_variant', c.tags),
            sourceErrorId: c.errorItemId,
            targetTags: c.tags,
            targetReason: reason,
            weight: 1.2,
        });
    }

    // 5. 综合拔高：把多个薄弱知识点组合
    const tagPool: string[] = [];
    const addTag = (t: string) => { if (t && !tagPool.includes(t)) tagPool.push(t); };
    if (input.focusTag) addTag(input.focusTag);
    input.weakTags.forEach((w) => addTag(w.tag));
    pool.forEach((c) => c.tags.forEach(addTag));
    for (let i = 0; i < nChallenge; i++) {
        const tags = tagPool.length === 0
            ? []
            : [tagPool[(i * 2) % tagPool.length], tagPool[(i * 2 + 1) % tagPool.length]].filter((t, idx, arr) => arr.indexOf(t) === idx);
        const reason = tags.length > 1
            ? `综合考查薄弱点「${tags.join('」「')}」，检验知识迁移与综合运用能力`
            : tags.length === 1
                ? `围绕薄弱点「${tags[0]}」设计的综合拔高题`
                : '综合拔高题，检验知识迁移能力';
        slots.push({
            itemType: 'challenge_synthesis',
            difficulty: difficultyFor('challenge_synthesis', tags),
            sourceErrorId: null,
            targetTags: tags,
            targetReason: reason,
            weight: 1.5,
        });
    }

    const points = allocatePoints(slots.map((s) => s.weight), 100);
    return slots.map((s, index) => ({
        orderIndex: index,
        itemType: s.itemType,
        difficulty: s.difficulty,
        points: points[index],
        sourceErrorId: s.sourceErrorId,
        targetTags: s.targetTags,
        targetReason: s.targetReason,
    }));
}

// ============================================================
//  数据库编排
// ============================================================

function emptyProfile(): LearningProfileData {
    return {
        overallMastery: 0,
        totalErrors: 0,
        masteredCount: 0,
        dueReviewCount: 0,
        dueReviews: [],
        practiceTotal: 0,
        practiceCorrect: 0,
        practiceAccuracy: 0,
        knowledge: [],
        weakTags: [],
        recurringMistakes: [],
    };
}

function parseJsonArray(value: string | null | undefined): string[] {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
        return [];
    }
}

/** 学情画像：整体掌握度、到期复习、各知识点掌握度与薄弱排序 */
export async function getUserLearningProfile(
    userId: string,
    options: { subjectId?: string } = {}
): Promise<LearningProfileData> {
    if (typeof prisma.errorItem?.findMany !== 'function') return emptyProfile();

    const now = Date.now();
    const items = await prisma.errorItem.findMany({
        where: { userId, ...(options.subjectId ? { subjectId: options.subjectId } : {}) },
        select: {
            id: true,
            questionText: true,
            masteryLevel: true,
            mistakeStatus: true,
            mistakeAnalysis: true,
            knowledgePoints: true,
            createdAt: true,
            subject: { select: { name: true } },
            tags: { select: { name: true } },
            reviewSchedules: { select: { scheduledFor: true, completedAt: true } },
        },
    });
    if (!items || items.length === 0) return emptyProfile();

    let practice: Array<{ errorItemId: string | null; isCorrect: boolean | null; knowledgePoints: string | null }> = [];
    if (typeof prisma.practiceRecord?.findMany === 'function') {
        try {
            practice = await prisma.practiceRecord.findMany({
                where: { userId },
                orderBy: { createdAt: 'desc' },
                take: 500,
                select: { errorItemId: true, isCorrect: true, knowledgePoints: true },
            });
        } catch (error) {
            logger.warn({ error }, 'Failed to load practice records for learning profile');
        }
    }

    const itemTagsById = new Map<string, string[]>();
    const dueReviews: DueReviewItem[] = [];
    const overdueByTag = new Map<string, number>();

    type Agg = { subject: string | null; errorCount: number; mastered: number; reviewing: number; practiceTotal: number; practiceCorrect: number; overdue: number };
    const agg = new Map<string, Agg>();
    const getAgg = (tag: string, subject: string | null): Agg => {
        let a = agg.get(tag);
        if (!a) {
            a = { subject, errorCount: 0, mastered: 0, reviewing: 0, practiceTotal: 0, practiceCorrect: 0, overdue: 0 };
            agg.set(tag, a);
        }
        return a;
    };

    let masterySum = 0;
    let masteredCount = 0;
    const recurring: string[] = [];

    for (const item of items) {
        const tags = extractItemTags(item);
        itemTagsById.set(item.id, tags);

        const level = item.masteryLevel || 0;
        masterySum += level >= 2 ? 100 : level === 1 ? 55 : 15;
        if (level >= 2) masteredCount++;

        // 到期复习：有未完成计划且已到期；或没有任何计划的历史待复习错题（创建超过 1 天）
        const openSchedules = (item.reviewSchedules || []).filter((s) => !s.completedAt);
        let dueAt: number | null = null;
        if (openSchedules.length > 0) {
            const earliest = Math.min(...openSchedules.map((s) => new Date(s.scheduledFor).getTime()));
            if (earliest <= now) dueAt = earliest;
        } else if ((item.reviewSchedules || []).length === 0 && level === 0) {
            const legacyDue = new Date(item.createdAt).getTime() + DAY_MS;
            if (legacyDue <= now) dueAt = legacyDue;
        }
        const isDue = dueAt !== null && level < 2;
        if (isDue && dueAt !== null) {
            dueReviews.push({
                errorItemId: item.id,
                questionPreview: (item.questionText || '').replace(/\s+/g, ' ').slice(0, 80),
                subjectName: item.subject?.name ?? null,
                scheduledFor: new Date(dueAt).toISOString(),
                overdueDays: Math.max(0, Math.floor((now - dueAt) / DAY_MS)),
                tags,
            });
        }

        if (level < 2 && item.mistakeAnalysis && item.mistakeAnalysis.trim() && recurring.length < 5) {
            const text = item.mistakeAnalysis.replace(/\s+/g, ' ').trim().slice(0, 80);
            if (!recurring.includes(text)) recurring.push(text);
        }

        for (const tag of tags) {
            const a = getAgg(tag, item.subject?.name ?? null);
            a.errorCount++;
            if (level >= 2) a.mastered++;
            else if (level === 1) a.reviewing++;
            if (isDue) {
                a.overdue++;
                overdueByTag.set(tag, (overdueByTag.get(tag) || 0) + 1);
            }
        }
    }

    let practiceTotal = 0;
    let practiceCorrect = 0;
    for (const record of practice) {
        practiceTotal++;
        if (record.isCorrect) practiceCorrect++;
        let tags = parseJsonArray(record.knowledgePoints);
        if (tags.length === 0 && record.errorItemId) tags = itemTagsById.get(record.errorItemId) || [];
        for (const tag of tags) {
            const a = agg.get(tag);
            if (!a) continue;
            a.practiceTotal++;
            if (record.isCorrect) a.practiceCorrect++;
        }
    }

    const knowledge: KnowledgeMasteryItem[] = Array.from(agg.entries()).map(([tag, a]) => {
        const result = computeKnowledgeMasteryScore({
            errorCount: a.errorCount,
            masteredCount: a.mastered,
            reviewingCount: a.reviewing,
            practiceTotal: a.practiceTotal,
            practiceCorrect: a.practiceCorrect,
            overdueCount: a.overdue,
        });
        return {
            tag,
            subject: a.subject,
            score: result.score,
            level: result.level,
            errorCount: a.errorCount,
            masteredCount: a.mastered,
            practiceTotal: a.practiceTotal,
            practiceCorrect: a.practiceCorrect,
            weaknessPriority: result.weaknessPriority,
            recommendedDifficulty: result.recommendedDifficulty,
        };
    });
    knowledge.sort((x, y) => y.weaknessPriority - x.weaknessPriority || x.tag.localeCompare(y.tag));

    dueReviews.sort((x, y) => y.overdueDays - x.overdueDays);

    return {
        overallMastery: Math.round(masterySum / items.length),
        totalErrors: items.length,
        masteredCount,
        dueReviewCount: dueReviews.length,
        dueReviews: dueReviews.slice(0, 20),
        practiceTotal,
        practiceCorrect,
        practiceAccuracy: practiceTotal > 0 ? Math.round((practiceCorrect / practiceTotal) * 100) : 0,
        knowledge,
        weakTags: knowledge.filter((k) => k.level !== 'proficient').slice(0, 5).map((k) => k.tag),
        recurringMistakes: recurring,
    };
}

export interface LearningErrorItemInput {
    id: string;
    questionText?: string | null;
    mistakeStatus?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    userNotes?: string | null;
    knowledgePoints?: string | null;
    tags?: Array<{ name: string }> | null;
}

/** 为「举一反三」构造个性化学习上下文与自适应元信息 */
export async function buildLearningContextForErrorItem(
    userId: string,
    errorItem: LearningErrorItemInput,
    appliedDifficulty: PracticeDifficulty = 'medium'
): Promise<{ learningContext?: SimilarQuestionLearningContext; adaptiveMeta: AdaptivePracticeMeta }> {
    const tags = extractItemTags(errorItem);

    let profile: LearningProfileData = emptyProfile();
    try {
        profile = await getUserLearningProfile(userId);
    } catch (error) {
        logger.warn({ error }, 'Failed to load learning profile for adaptive practice');
    }
    const relevant = profile.knowledge.filter((k) => tags.includes(k.tag));

    let recentRecords: Array<{ questionText: string | null; isCorrect: boolean | null }> = [];
    if (typeof prisma.practiceRecord?.findMany === 'function') {
        try {
            recentRecords = await prisma.practiceRecord.findMany({
                where: { userId, errorItemId: errorItem.id },
                orderBy: { createdAt: 'desc' },
                take: 5,
                select: { questionText: true, isCorrect: true },
            });
        } catch (error) {
            logger.warn({ error }, 'Failed to load recent practice records');
        }
    }

    let recurringPatterns: string[] = [];
    if (tags.length > 0 && typeof prisma.errorItem?.findMany === 'function') {
        try {
            const siblings = await prisma.errorItem.findMany({
                where: {
                    userId,
                    id: { not: errorItem.id },
                    mistakeAnalysis: { not: null },
                    tags: { some: { name: { in: tags } } },
                },
                orderBy: { createdAt: 'desc' },
                take: 5,
                select: { mistakeAnalysis: true },
            });
            recurringPatterns = siblings
                .map((s) => (s.mistakeAnalysis || '').replace(/\s+/g, ' ').trim().slice(0, 100))
                .filter(Boolean);
        } catch (error) {
            logger.warn({ error }, 'Failed to load sibling mistake patterns');
        }
    }

    const recentQuestions = recentRecords
        .map((r) => r.questionText || '')
        .filter((q) => q.trim().length > 0);
    const learningContext = buildSimilarLearningContext({
        mistakeStatus: errorItem.mistakeStatus,
        wrongAnswerText: errorItem.wrongAnswerText,
        mistakeAnalysis: errorItem.mistakeAnalysis,
        userNotes: errorItem.userNotes,
        tagMastery: relevant.map((k) => ({ tag: k.tag, score: k.score, errorCount: k.errorCount })),
        recurringMistakePatterns: recurringPatterns,
        recentPracticedQuestions: recentQuestions,
        practiceTotal: recentRecords.length,
        practiceCorrect: recentRecords.filter((r) => r.isCorrect).length,
    });

    const avgScore = relevant.length > 0
        ? Math.round(relevant.reduce((acc, k) => acc + k.score, 0) / relevant.length)
        : null;
    const weakest = relevant.length > 0
        ? [...relevant].sort((a, b) => a.score - b.score)[0]
        : null;

    const adaptiveMeta: AdaptivePracticeMeta = {
        targetTags: tags,
        tagMasteryScore: avgScore,
        recommendedDifficulty: weakest ? weakest.recommendedDifficulty : 'medium',
        appliedDifficulty,
        mistakeSummary: errorItem.mistakeAnalysis?.replace(/\s+/g, ' ').trim().slice(0, 160) || null,
        usedLearningContext: !!learningContext,
    };

    return { learningContext, adaptiveMeta };
}

export interface RecordOutcomeParams {
    userId: string;
    errorItemId: string;
    isCorrect: boolean;
    selfRating?: SelfRating | null;
    difficulty?: string | null;
}

function nextRecommendedDifficulty(isCorrect: boolean, selfRating?: SelfRating | null, difficulty?: string | null): PracticeDifficulty {
    if (!isCorrect || selfRating === 'still_confused') return 'easy';
    if (selfRating === 'partial') return 'medium';
    const current = (DIFFICULTY_ORDER as string[]).includes(difficulty || '') ? (difficulty as PracticeDifficulty) : 'medium';
    return bumpDifficulty(current, 1);
}

/** 练习结果回写：更新错题掌握等级，并按艾宾浩斯推进/重置复习计划 */
export async function recordLearningOutcome(params: RecordOutcomeParams): Promise<LearningOutcomeUpdate | null> {
    const { userId, errorItemId, isCorrect, selfRating, difficulty } = params;
    if (typeof prisma.errorItem?.findFirst !== 'function' || typeof prisma.errorItem?.update !== 'function') return null;

    const item = await prisma.errorItem.findFirst({
        where: { id: errorItemId, userId },
        select: { id: true, masteryLevel: true },
    });
    if (!item) return null;

    // 统计包含本次在内的连续答对次数
    let consecutive = isCorrect ? 1 : 0;
    if (isCorrect && typeof prisma.practiceRecord?.findMany === 'function') {
        try {
            const recent = await prisma.practiceRecord.findMany({
                where: { userId, errorItemId },
                orderBy: { createdAt: 'desc' },
                take: 5,
                select: { isCorrect: true },
            });
            let streak = 0;
            for (const r of recent) {
                if (r.isCorrect) streak++;
                else break;
            }
            consecutive = Math.max(1, streak);
        } catch (error) {
            logger.warn({ error }, 'Failed to compute consecutive correct streak');
        }
    }

    const previous = item.masteryLevel || 0;
    const newLevel = computeNextMasteryLevel(previous, consecutive, isCorrect, selfRating, difficulty);
    if (newLevel !== previous) {
        await prisma.errorItem.update({ where: { id: errorItemId }, data: { masteryLevel: newLevel } });
    }

    let nextReviewDate: string | null = null;
    let intervalDays: number | null = null;
    if (typeof prisma.reviewSchedule?.create === 'function') {
        try {
            const priorCorrect = isCorrect ? Math.max(0, consecutive - 1) : 0;
            const plan = calculateAdaptiveNextReviewDate(priorCorrect, isCorrect, selfRating);
            if (typeof prisma.reviewSchedule?.updateMany === 'function') {
                await prisma.reviewSchedule.updateMany({
                    where: { errorItemId, completedAt: null },
                    data: { completedAt: new Date(), isCorrect: isCorrect && selfRating !== 'still_confused' },
                });
            }
            await prisma.reviewSchedule.create({
                data: { errorItemId, scheduledFor: plan.nextDate },
            });
            nextReviewDate = plan.nextDate.toISOString();
            intervalDays = plan.intervalDays;
        } catch (error) {
            logger.warn({ error, errorItemId }, 'Failed to update review schedule (non-fatal)');
        }
    }

    return {
        errorItemId,
        previousMasteryLevel: previous,
        newMasteryLevel: newLevel,
        nextReviewDate,
        intervalDays,
        recommendedDifficulty: nextRecommendedDifficulty(isCorrect, selfRating, difficulty),
    };
}

/** 错题入库后创建首次复习计划（失败不影响主流程） */
export async function scheduleInitialReview(errorItemId: string): Promise<void> {
    if (typeof prisma.reviewSchedule?.create !== 'function') return;
    try {
        await prisma.reviewSchedule.create({
            data: { errorItemId, scheduledFor: calculateNextReviewDate(0) },
        });
    } catch (error) {
        logger.warn({ error, errorItemId }, 'Failed to schedule initial review (non-fatal)');
    }
}
