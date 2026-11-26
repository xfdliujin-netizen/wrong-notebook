import { ParsedQuestion } from "@/lib/ai/types";

// 通用分页响应类型
export interface PaginatedResponse<T> {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
}

export interface Tag {
    id: string;
    name: string;
    category: string;
    subject: string;
    subcategory?: string | null;
    createdAt: string;
    updatedAt: string;
    _count?: {
        errorItems: number;
    };
}

// AI Model types
export interface AIModel {
    id: string;
    name: string;
    owned_by?: string;
}

export interface ModelsResponse {
    models: AIModel[];
    error?: string;
}

export interface Notebook {
    id: string;
    name: string;
    userId: string;
    createdAt: string;
    updatedAt: string;
    _count?: {
        errorItems: number;
    };
}

export interface ErrorItem {
    id: string;
    userId: string;
    subjectId?: string | null;
    subject?: Notebook | null;
    originalImageUrl: string;
    ocrText?: string | null;
    questionText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    mistakeStatus?: 'not_attempted' | 'wrong_attempt' | 'unknown' | string | null;
    knowledgePoints?: string | null;

    source?: string | null;
    errorType?: string | null;
    userNotes?: string | null;
    tags?: Tag[];
    practiceRecords?: PracticeRecordSummary[];
    reviewSchedules?: ReviewScheduleSummary[];

    masteryLevel: number;
    gradeSemester?: string | null;
    paperLevel?: string | null;

    createdAt: string;
    updatedAt: string;
}

// For creation/updates
export interface CreateErrorItemRequest extends ParsedQuestion {
    originalImageUrl: string;
    subjectId?: string;
    gradeSemester?: string;
    paperLevel?: string;
}

export type AnalyzeResponse = ParsedQuestion;

export interface UserProfile {
    id: string;
    email: string;
    name?: string | null;
    educationStage?: string | null;
    enrollmentYear?: number | null;
    role: string;
    isActive: boolean;
}

export interface UpdateUserProfileRequest {
    name?: string;
    email?: string;
    educationStage?: string;
    enrollmentYear?: number;
    password?: string;
}

export interface OpenAIInstance {
    id: string;           // 唯一标识 (UUID)
    name: string;         // 用户自定义名称
    apiKey: string;
    baseUrl: string;
    model: string;
    /**
     * 关闭推理模型的「思考模式」。
     *
     * 背景：部分推理模型默认开启思考模式，思维链 token 会计入
     * max_tokens。当推理长度超出上限时 finish_reason 为 "length"，
     * content 返回空字符串，导致解析失败（表现为 AI_UNKNOWN_ERROR / 502）。
     *
     * - true：强制关闭思考模式（推荐，结构化输出更稳定）
     * - false：强制开启思考模式（需自行调大 max_tokens）
     * - undefined：交由后端判定。若环境变量 THINKING_CAPABLE_HOSTS 中配置了
     *   该端点，则默认关闭；未配置则保持原有行为。
     */
    disableThinking?: boolean;
}

export interface RuntimeConfig {
    timeouts: {
        analyze: number; // 毫秒；可对已登录用户公开，不包含 AI 配置或密钥
    };
}

export interface AppConfig {
    aiProvider: 'gemini' | 'openai' | 'azure';
    allowRegistration?: boolean;
    openai?: {
        instances?: OpenAIInstance[];
        activeInstanceId?: string;
    };
    gemini?: {
        apiKey?: string;
        baseUrl?: string;
        model?: string;
    };
    azure?: {
        apiKey?: string;
        endpoint?: string;       // Azure 资源端点 (https://xxx.openai.azure.com)
        deploymentName?: string; // 部署名称
        apiVersion?: string;     // API 版本 (如 2024-02-15-preview)
        model?: string;          // 显示用模型名 (如 gpt-4o)
    };
    prompts?: {
        analyze?: string;
        similar?: string;
    };
    timeouts?: {
        analyze?: number; // 毫秒
    };
}


export interface AnalyticsData {
    totalErrors: number;
    masteredCount: number;
    masteryRate: number;
    subjectStats: { name: string; value: number }[];
    activityData: { date: string; count: number }[];
}

export interface PracticeStatsData {
    subjectStats: { name: string; value: number }[];
    activityStats: { date: string; total: number; correct: number;[key: string]: number | string }[];
    difficultyStats: { name: string; value: number }[];
    overallStats: { total: number; correct: number; rate: string };
}

export interface TagStats {
    tag: string;
    count: number;
}

export interface TagStatsResponse {
    stats: TagStats[];
}

export interface TagSuggestionsResponse {
    suggestions: string[];
}

export interface AdminUser extends UserProfile {
    createdAt: string;
    _count: {
        errorItems: number;
        practiceRecords: number;
    };
}

export interface AdminDashboardData {
    overview: {
        totalUsers: number;
        totalErrorItems: number;
        totalPracticeRecords: number;
        totalSubjects: number;
    };
    userStats: AdminUserStats[];
    subjectDistribution: { name: string; count: number }[];
    dailyTrend: { date: string; count: number }[];
    masteryDistribution: {
        new: number;
        reviewing: number;
        mastered: number;
    };
}

export interface AdminUserStats {
    id: string;
    name: string | null;
    email: string;
    role: string;
    isActive: boolean;
    createdAt: string;
    educationStage: string | null;
    enrollmentYear: number | null;
    errorCount: number;
    practiceCount: number;
    notebookCount: number;
}

export interface AdminUserDetail {
    user: {
        id: string;
        name: string | null;
        email: string;
        role: string;
        isActive: boolean;
        createdAt: string;
        educationStage: string | null;
        enrollmentYear: number | null;
    };
    notebooks: { id: string; name: string; errorCount: number }[];
    errorCount: number;
    practiceCount: number;
    notebookCount: number;
    recent7DaysCount: number;
    masteryDistribution: {
        new: number;
        reviewing: number;
        mastered: number;
    };
    subjectDistribution: { name: string; count: number }[];
    recentErrorItems: {
        id: string;
        questionText: string | null;
        ocrText: string | null;
        masteryLevel: number;
        createdAt: string;
        subject: { name: string } | null;
    }[];
}

export interface RegisterRequest {
    name: string;
    email: string;
    password: string;
    educationStage: string;
    enrollmentYear: number;
}


// ============================================================
//  自学习闭环 / AI 智能试卷
// ============================================================

export type SelfRating = 'mastered' | 'partial' | 'still_confused';
export type PracticeDifficulty = 'easy' | 'medium' | 'hard' | 'harder';

export interface PracticeRecordSummary {
    id: string;
    errorItemId?: string | null;
    subject?: string | null;
    difficulty?: string | null;
    isCorrect?: boolean | null;
    selfRating?: string | null;
    aiScore?: number | null;
    sourceType?: string | null;
    questionText?: string | null;
    createdAt: string;
}

export interface ReviewScheduleSummary {
    id: string;
    errorItemId: string;
    scheduledFor: string;
    completedAt?: string | null;
    isCorrect?: boolean | null;
}

export interface KnowledgeMasteryItem {
    tag: string;
    subject?: string | null;
    score: number; // 0..100
    level: 'weak' | 'developing' | 'proficient';
    errorCount: number;
    masteredCount: number;
    practiceTotal: number;
    practiceCorrect: number;
    weaknessPriority: number;
    recommendedDifficulty: PracticeDifficulty;
}

export interface DueReviewItem {
    errorItemId: string;
    questionPreview: string;
    subjectName?: string | null;
    scheduledFor: string;
    overdueDays: number;
    tags: string[];
}

export interface LearningProfileData {
    overallMastery: number; // 0..100
    totalErrors: number;
    masteredCount: number;
    dueReviewCount: number;
    dueReviews: DueReviewItem[];
    practiceTotal: number;
    practiceCorrect: number;
    practiceAccuracy: number; // 0..100
    knowledge: KnowledgeMasteryItem[];
    weakTags: string[];
    recurringMistakes: string[];
}

export interface AdaptivePracticeMeta {
    targetTags: string[];
    tagMasteryScore: number | null;
    recommendedDifficulty: PracticeDifficulty;
    appliedDifficulty: PracticeDifficulty;
    mistakeSummary?: string | null;
    usedLearningContext: boolean;
}

export interface AdaptivePracticeResponse extends ParsedQuestion {
    adaptiveMeta?: AdaptivePracticeMeta;
}

export interface GradeAnswerResponse {
    isCorrect: boolean;
    score: number;
    feedback: string;
    errorStep: string;
    suggestion: string;
}

export interface LearningOutcomeUpdate {
    errorItemId: string;
    previousMasteryLevel: number;
    newMasteryLevel: number;
    nextReviewDate: string | null;
    intervalDays: number | null;
    recommendedDifficulty: PracticeDifficulty;
}

export type PaperStrategy = 'adaptive' | 'review_due' | 'weak_points' | 'custom';
export type PaperItemType = 'review_original' | 'targeted_variant' | 'challenge_synthesis';

export interface ExamPaperSummary {
    id: string;
    title: string;
    subject?: string | null;
    strategy: PaperStrategy | string;
    status: 'draft' | 'in_progress' | 'completed' | string;
    targetTags: string[];
    totalScore: number;
    earnedScore?: number | null;
    correctCount: number;
    totalCount: number;
    createdAt: string;
    completedAt?: string | null;
}

export interface ExamPaperItemDetail {
    id: string;
    paperId: string;
    orderIndex: number;
    itemType: PaperItemType | string;
    difficulty: string;
    points: number;
    sourceErrorId?: string | null;
    questionText: string;
    answerText: string;
    analysis: string;
    knowledgePoints: string[];
    targetReason?: string | null;
    originalImageUrl?: string | null;
    userAnswer?: string | null;
    userNotes?: string | null;
    isCorrect?: boolean | null;
    selfRating?: string | null;
    earnedPoints?: number | null;
    aiFeedback?: string | null;
    savedToErrorId?: string | null;
    answeredAt?: string | null;
}

export interface ExamPaperDetail extends ExamPaperSummary {
    subjectId?: string | null;
    items: ExamPaperItemDetail[];
}

export interface GeneratePaperRequest {
    strategy: PaperStrategy;
    subjectId?: string;
    count?: number;
    difficulty?: 'adaptive' | PracticeDifficulty;
    mix?: { original: number; variant: number; challenge: number };
    title?: string;
    tag?: string;
    errorItemIds?: string[];
    language?: 'zh' | 'en';
}

export interface SubmitPaperAnswer {
    itemId: string;
    userAnswer?: string;
    userNotes?: string;
    selfRating?: SelfRating;
}

export interface SubmitPaperRequest {
    answers: SubmitPaperAnswer[];
    useAiGrading?: boolean;
    autoSaveWrongToNotebook?: boolean;
    completePaper?: boolean;
    language?: 'zh' | 'en';
}

export interface SubmitPaperResponse {
    paper: ExamPaperDetail;
    learningUpdates: LearningOutcomeUpdate[];
    savedErrorIds: string[];
}