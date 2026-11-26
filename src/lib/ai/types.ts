// Re-export the Zod-validated type from schema.ts
export type { ParsedQuestionFromSchema as ParsedQuestion } from './schema';
import type { ParsedQuestionFromSchema } from './schema';

// Import and re-export MistakeStatus from the single source of truth
import type { MistakeStatus } from '../mistake-status';
export type { MistakeStatus };

export type DifficultyLevel = 'easy' | 'medium' | 'hard' | 'harder';

export interface ReanswerQuestionResult {
    answerText: string;
    analysis: string;
    knowledgePoints: string[];
    wrongAnswerText: string;
    mistakeAnalysis: string;
    mistakeStatus: MistakeStatus;
}

export interface GeogebraAnalysisResult {
    suitable: boolean;
    commands: string[];
    description: string;
}

export interface SimilarQuestionLearningContext {
    mistakeStatus?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    userNotes?: string | null;
    tagMasterySummary?: string | null;
    recurringMistakePatterns?: string[];
    recentPracticedQuestions?: string[];
    practiceAccuracySummary?: string | null;
}

export interface GradeAnswerInput {
    questionText: string;
    standardAnswer: string;
    analysis: string;
    userAnswer: string;
    userNotes?: string;
    knowledgePoints?: string[];
    language?: 'zh' | 'en';
}

export interface GradeAnswerResult {
    isCorrect: boolean;
    score: number; // 0-100
    feedback: string;
    errorStep: string;
    suggestion: string;
}

export interface SynthesisQuestionInput {
    subject: string;
    knowledgePoints: string[];
    difficulty: DifficultyLevel;
    language?: 'zh' | 'en';
    gradeSemester?: string | null;
    weaknessSummary?: string;
    recurringMistakes?: string[];
    sampleQuestions?: string[];
    avoidQuestions?: string[];
}

export interface AIService {
    analyzeImage(imageBase64: string, mimeType?: string, language?: 'zh' | 'en', grade?: 7 | 8 | 9 | 10 | 11 | 12 | null, subject?: string | null, gradeSemester?: string | null): Promise<ParsedQuestionFromSchema>;
    generateSimilarQuestion(originalQuestion: string, knowledgePoints: string[], language?: 'zh' | 'en', difficulty?: DifficultyLevel, gradeSemester?: string | null, learningContext?: SimilarQuestionLearningContext): Promise<ParsedQuestionFromSchema>;
    gradePracticeAnswer(input: GradeAnswerInput): Promise<GradeAnswerResult>;
    generateSynthesisQuestion(input: SynthesisQuestionInput): Promise<ParsedQuestionFromSchema>;
    reanswerQuestion(questionText: string, language?: 'zh' | 'en', subject?: string | null, imageBase64?: string, gradeSemester?: string | null): Promise<ReanswerQuestionResult>;
    analyzeForGeogebra(questionText: string, answerText: string, analysis: string, previousErrors?: string): Promise<GeogebraAnalysisResult>;
}

export interface AIConfig {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    /**
     * 关闭推理模型的「思考模式」。
     * true = 强制关闭；false = 强制开启；undefined = 由 Provider 按端点自动判定。
     */
    disableThinking?: boolean;
    // Azure OpenAI 特有字段
    azureDeployment?: string;   // Azure 部署名称
    azureApiVersion?: string;   // API 版本 (如 2024-02-15-preview)
}
