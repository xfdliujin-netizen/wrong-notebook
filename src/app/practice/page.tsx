"use client";

import { useState, Suspense, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
    Loader2,
    RefreshCw,
    CheckCircle,
    Send,
    XCircle,
    ArrowLeft,
    Sparkles,
    Brain,
    CalendarClock,
    HelpCircle,
    ThumbsUp,
    AlertTriangle,
} from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";
import {
    AdaptivePracticeResponse,
    GradeAnswerResponse,
    LearningOutcomeUpdate,
    PracticeDifficulty,
    RuntimeConfig,
    SelfRating,
} from "@/types/api";
import { frontendLogger } from "@/lib/frontend-logger";
import { useToast } from "@/components/ui/toast-provider";

export const dynamic = "force-dynamic";

const DIFFICULTY_LABELS: Record<PracticeDifficulty, string> = {
    easy: "基础巩固",
    medium: "标准变式",
    hard: "进阶提升",
    harder: "压轴挑战",
};

function simpleLocalMatch(userAnswer: string, standardAnswer: string): boolean {
    const normalize = (str: string) => str.trim().toLowerCase().replace(/[.,;!。，；！]/g, "");
    const user = normalize(userAnswer);
    const correct = normalize(standardAnswer);
    if (!user) return false;
    if (user === correct) return true;
    if (/^[a-d]$/.test(user) && correct.startsWith(user)) return true;
    if (correct.includes(user) && user.length > 1) return true;
    return false;
}

function PracticeContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const errorItemId = searchParams.get("id");
    const { t, language } = useLanguage();
    const toast = useToast();

    const [question, setQuestion] = useState<AdaptivePracticeResponse | null>(null);
    const [loading, setLoading] = useState(false);
    const [grading, setGrading] = useState(false);
    const [recording, setRecording] = useState(false);
    const [showAnswer, setShowAnswer] = useState(false);
    const [userAnswer, setUserAnswer] = useState("");
    const [notes, setNotes] = useState("");
    const [useAiGrading, setUseAiGrading] = useState(true);
    const [isSubmitted, setIsSubmitted] = useState(false);
    const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
    const [gradeResult, setGradeResult] = useState<GradeAnswerResponse | null>(null);
    const [selectedRating, setSelectedRating] = useState<SelfRating | null>(null);
    const [learningUpdate, setLearningUpdate] = useState<LearningOutcomeUpdate | null>(null);
    const [config, setConfig] = useState<RuntimeConfig | null>(null);
    const [difficulty, setDifficulty] = useState<PracticeDifficulty>("medium");
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        apiClient
            .get<RuntimeConfig>("/api/runtime-config")
            .then((data) => {
                setConfig(data);
                if (data.timeouts?.analyze) {
                    frontendLogger.info("[Config]", "Loaded timeout settings", {
                        analyze: data.timeouts.analyze,
                    });
                }
            })
            .catch((err) => console.error(err));
    }, []);

    const generateQuestion = async (overrideDifficulty?: PracticeDifficulty) => {
        if (!errorItemId) return;
        const targetDifficulty = overrideDifficulty || difficulty;
        if (overrideDifficulty) setDifficulty(overrideDifficulty);

        setLoading(true);
        setError(null);
        setUserAnswer("");
        setNotes("");
        setIsSubmitted(false);
        setIsCorrect(null);
        setGradeResult(null);
        setSelectedRating(null);
        setLearningUpdate(null);
        setShowAnswer(false);

        try {
            const timeout = config?.timeouts?.analyze || 180000;
            const data = await apiClient.post<AdaptivePracticeResponse>(
                "/api/practice/generate",
                {
                    errorItemId,
                    language,
                    difficulty: targetDifficulty,
                },
                { timeout }
            );
            setQuestion(data);
        } catch (err: unknown) {
            console.error(err);
            const apiErr = err as { data?: { message?: string } };
            const msg = apiErr.data?.message || "";
            let errorMessage = t.practice.errors?.default || "Failed to generate";
            if (msg.includes("AI_CONNECTION_FAILED")) errorMessage = t.errors?.aiConnectionFailed || errorMessage;
            else if (msg.includes("AI_RESPONSE_ERROR")) errorMessage = t.errors?.aiResponseError || errorMessage;
            else if (msg.includes("AI_AUTH_ERROR")) errorMessage = t.errors?.aiAuth || errorMessage;
            else if (msg.includes("AI_UNKNOWN_ERROR")) errorMessage = t.errors?.AI_UNKNOWN_ERROR || errorMessage;
            setError(errorMessage);
        } finally {
            setLoading(false);
        }
    };

    const recordPracticeResult = async (opts: {
        correct: boolean;
        rating?: SelfRating;
        grade?: GradeAnswerResponse | null;
    }) => {
        if (!question) return;
        setRecording(true);
        try {
            const feedbackText = opts.grade
                ? [opts.grade.feedback, opts.grade.errorStep, opts.grade.suggestion].filter(Boolean).join("\n")
                : undefined;

            const res = await apiClient.post<{ learningUpdate?: LearningOutcomeUpdate }>("/api/practice/record", {
                subject: question.subject || "其他",
                difficulty,
                isCorrect: opts.correct,
                errorItemId,
                selfRating: opts.rating,
                aiScore: opts.grade?.score,
                aiFeedback: feedbackText,
                questionText: question.questionText,
                answerText: question.answerText,
                analysis: question.analysis,
                userAnswer,
                userNotes: notes,
                knowledgePoints: question.knowledgePoints,
                sourceType: "practice",
            });
            if (res?.learningUpdate) {
                setLearningUpdate(res.learningUpdate);
            }
            if (opts.rating) {
                setSelectedRating(opts.rating);
                toast.success("已更新掌握度与遗忘曲线复习计划");
            }
        } catch (err) {
            console.error("Failed to save practice record:", err);
        } finally {
            setRecording(false);
        }
    };

    const submitAnswer = async () => {
        if (!userAnswer.trim() || !question) return;
        setGrading(true);
        let correct = false;
        let graded: GradeAnswerResponse | null = null;

        try {
            if (useAiGrading) {
                try {
                    graded = await apiClient.post<GradeAnswerResponse>(
                        "/api/practice/grade",
                        {
                            questionText: question.questionText,
                            standardAnswer: question.answerText,
                            analysis: question.analysis,
                            userAnswer,
                            userNotes: notes || undefined,
                            knowledgePoints: question.knowledgePoints,
                            language,
                        },
                        { timeout: config?.timeouts?.analyze || 120000 }
                    );
                    correct = graded.isCorrect;
                } catch (err) {
                    console.warn("AI grading failed, falling back to local match:", err);
                    toast.info("AI 批改暂不可用，已切换本地比对");
                    correct = simpleLocalMatch(userAnswer, question.answerText);
                }
            } else {
                correct = simpleLocalMatch(userAnswer, question.answerText);
            }

            setGradeResult(graded);
            setIsCorrect(correct);
            setIsSubmitted(true);
            setShowAnswer(true);

            await recordPracticeResult({ correct, grade: graded });
        } finally {
            setGrading(false);
        }
    };

    const handleSelfRating = async (rating: SelfRating) => {
        const correct = rating === "mastered";
        setIsCorrect(correct);
        await recordPracticeResult({ correct, rating, grade: gradeResult });
    };

    if (!errorItemId) {
        return (
            <div className="max-w-lg mx-auto py-16 text-center space-y-4">
                <p className="text-muted-foreground">{t.practice.invalidRequest || "请选择一道错题开始举一反三练习"}</p>
                <Link href="/notebooks">
                    <Button>前往错题本</Button>
                </Link>
            </div>
        );
    }

    const meta = question?.adaptiveMeta;

    return (
        <div className="max-w-3xl mx-auto space-y-6">
            <div className="flex items-center justify-between gap-2">
                <Button variant="ghost" size="sm" onClick={() => router.back()}>
                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                    {t.common?.back || "返回"}
                </Button>
                <Link href={`/error-items/${errorItemId}`}>
                    <Button variant="outline" size="sm">
                        查看原错题
                    </Button>
                </Link>
            </div>

            <div className="text-center space-y-3">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                    <Brain className="h-3.5 w-3.5" />
                    AI 自适应举一反三 · 错因记忆 + 防重复出题
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t.practice.title}</h1>
                <p className="text-sm sm:text-base text-muted-foreground">{t.practice.subtitle}</p>

                {error && (
                    <div className="bg-destructive/10 border border-destructive/30 text-destructive px-4 py-3 rounded-xl text-sm text-left" role="alert">
                        <strong>{t.common?.error || "Error"}: </strong>
                        <span className="whitespace-pre-wrap">{error}</span>
                    </div>
                )}

                {!question && (
                    <Card className="mt-4">
                        <CardContent className="pt-6 flex flex-col items-center gap-5">
                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <span className="text-sm font-medium text-muted-foreground">
                                    {t.practice.difficulty?.label || "难度"}:
                                </span>
                                {(["easy", "medium", "hard", "harder"] as PracticeDifficulty[]).map((level) => (
                                    <Button
                                        key={level}
                                        size="sm"
                                        variant={difficulty === level ? "default" : "outline"}
                                        onClick={() => setDifficulty(level)}
                                    >
                                        {t.practice.difficulty?.[level] || DIFFICULTY_LABELS[level]}
                                    </Button>
                                ))}
                            </div>

                            <Button size="lg" onClick={() => generateQuestion()} disabled={loading} className="min-w-[200px]">
                                {loading ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        {t.practice.generating}
                                    </>
                                ) : (
                                    <>
                                        <Sparkles className="mr-2 h-4 w-4" />
                                        {t.practice.generate}
                                    </>
                                )}
                            </Button>
                        </CardContent>
                    </Card>
                )}
            </div>

            {question && (
                <div className="space-y-5">
                    {/* Adaptive Learning Context Banner */}
                    {meta && (
                        <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-xs sm:text-sm space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="default" className="gap-1">
                                    <Brain className="h-3 w-3" />
                                    {meta.usedLearningContext ? "已注入历史错因与薄弱画像" : "智能变式生成"}
                                </Badge>
                                {meta.tagMasteryScore !== null && (
                                    <Badge variant="secondary">
                                        当前考点掌握度：{meta.tagMasteryScore}%
                                    </Badge>
                                )}
                                <Badge variant="outline">
                                    系统推荐难度：{DIFFICULTY_LABELS[meta.recommendedDifficulty] || meta.recommendedDifficulty}
                                </Badge>
                            </div>
                            {meta.mistakeSummary && (
                                <p className="text-muted-foreground">
                                    <strong className="text-foreground">针对历史易错点：</strong>
                                    {meta.mistakeSummary}
                                </p>
                            )}
                        </div>
                    )}

                    {/* Question Card */}
                    <Card className="border-primary/40 shadow-sm">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex flex-wrap justify-between items-center gap-2 text-base sm:text-lg">
                                <span>{t.app.practiceProblem}</span>
                                <div className="flex items-center gap-2">
                                    <select
                                        value={difficulty}
                                        onChange={(e) => setDifficulty(e.target.value as PracticeDifficulty)}
                                        className="h-8 text-xs border rounded-md px-2 bg-background font-normal"
                                        disabled={loading}
                                    >
                                        <option value="easy">{t.practice.difficulty?.easy || "基础"}</option>
                                        <option value="medium">{t.practice.difficulty?.medium || "中等"}</option>
                                        <option value="hard">{t.practice.difficulty?.hard || "进阶"}</option>
                                        <option value="harder">{t.practice.difficulty?.harder || "挑战"}</option>
                                    </select>
                                    <Button variant="outline" size="sm" onClick={() => generateQuestion()} disabled={loading}>
                                        {loading ? (
                                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                        )}
                                        {t.practice.regenerate}
                                    </Button>
                                </div>
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <MarkdownRenderer content={question.questionText} className="font-medium leading-relaxed" />
                        </CardContent>
                    </Card>

                    {/* Answer Input Card */}
                    <Card>
                        <CardHeader className="pb-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <CardTitle className="text-base">{t.app.yourAnswer || "你的答案"}</CardTitle>
                                {!isSubmitted && (
                                    <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={useAiGrading}
                                            onChange={(e) => setUseAiGrading(e.target.checked)}
                                            className="rounded border-input accent-primary"
                                        />
                                        启用 AI 语义批改（识别步骤与等价表达）
                                    </label>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <Input
                                placeholder={t.app.answerPlaceholder || "输入你的答案..."}
                                value={userAnswer}
                                onChange={(e) => setUserAnswer(e.target.value)}
                                disabled={isSubmitted || grading}
                                className="text-base"
                            />
                            <Textarea
                                placeholder={t.app.notesPlaceholder || "记录解题步骤或思路（可选，AI 批改会结合你的思路定位错因）..."}
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                disabled={isSubmitted || grading}
                                rows={3}
                            />
                            {!isSubmitted && (
                                <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            setShowAnswer(true);
                                            setIsSubmitted(true);
                                            setIsCorrect(false);
                                        }}
                                    >
                                        不会做，直接看解析
                                    </Button>
                                    <Button onClick={submitAnswer} disabled={!userAnswer.trim() || grading}>
                                        {grading ? (
                                            <>
                                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                AI 批改中...
                                            </>
                                        ) : (
                                            <>
                                                <Send className="mr-2 h-4 w-4" />
                                                {t.app.submitAnswer || "提交答案"}
                                            </>
                                        )}
                                    </Button>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* Grading & Self-Rating Feedback Loop */}
                    {isSubmitted && (
                        <Card className={isCorrect ? "border-emerald-500/50 bg-emerald-500/5" : "border-amber-500/50 bg-amber-500/5"}>
                            <CardContent className="pt-5 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                        {isCorrect ? (
                                            <CheckCircle className="h-7 w-7 text-emerald-600 shrink-0" />
                                        ) : (
                                            <XCircle className="h-7 w-7 text-amber-600 shrink-0" />
                                        )}
                                        <div>
                                            <h3 className={`text-lg font-bold ${isCorrect ? "text-emerald-700" : "text-amber-700"}`}>
                                                {isCorrect ? (t.practice.correct || "回答正确！") : (t.practice.incorrect || "仍需巩固")}
                                            </h3>
                                            {gradeResult && (
                                                <p className="text-sm text-muted-foreground">
                                                    AI 评分：<strong className="text-foreground">{gradeResult.score} / 100</strong>
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {gradeResult && (
                                    <div className="rounded-lg border bg-card p-3.5 text-sm space-y-2">
                                        {gradeResult.feedback && (
                                            <p><strong className="text-foreground">AI 点评：</strong>{gradeResult.feedback}</p>
                                        )}
                                        {gradeResult.errorStep && (
                                            <p className="text-amber-700"><strong>易错步骤定位：</strong>{gradeResult.errorStep}</p>
                                        )}
                                        {gradeResult.suggestion && (
                                            <p className="text-muted-foreground"><strong>提分建议：</strong>{gradeResult.suggestion}</p>
                                        )}
                                    </div>
                                )}

                                {/* Self Rating Buttons */}
                                <div className="space-y-2 pt-2 border-t">
                                    <p className="text-xs font-medium text-muted-foreground">
                                        自我评估掌握程度（将自动校准该错题的掌握度与艾宾浩斯复习间隔）：
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        <Button
                                            size="sm"
                                            variant={selectedRating === "mastered" ? "default" : "outline"}
                                            className={selectedRating === "mastered" ? "bg-emerald-600 hover:bg-emerald-700" : ""}
                                            disabled={recording}
                                            onClick={() => handleSelfRating("mastered")}
                                        >
                                            <ThumbsUp className="mr-1.5 h-3.5 w-3.5" />
                                            完全掌握
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant={selectedRating === "partial" ? "default" : "outline"}
                                            disabled={recording}
                                            onClick={() => handleSelfRating("partial")}
                                        >
                                            <HelpCircle className="mr-1.5 h-3.5 w-3.5" />
                                            还有些模糊
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant={selectedRating === "still_confused" ? "destructive" : "outline"}
                                            disabled={recording}
                                            onClick={() => handleSelfRating("still_confused")}
                                        >
                                            <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                                            仍不会 / 需重练
                                        </Button>
                                    </div>
                                </div>

                                {/* Learning Loop Update Confirmation */}
                                {learningUpdate && (
                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary/10 px-3.5 py-2.5 text-xs sm:text-sm">
                                        <div className="flex flex-wrap items-center gap-3">
                                            <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                                                <CalendarClock className="h-4 w-4" />
                                                {learningUpdate.nextReviewDate
                                                    ? `下次复习已排期：${new Date(learningUpdate.nextReviewDate).toLocaleDateString()}（${learningUpdate.intervalDays ?? 1} 天后）`
                                                    : "掌握状态已更新"}
                                            </span>
                                            <Badge variant="secondary">
                                                推荐下题难度：{DIFFICULTY_LABELS[learningUpdate.recommendedDifficulty]}
                                            </Badge>
                                        </div>
                                        <Button
                                            size="sm"
                                            onClick={() => generateQuestion(learningUpdate.recommendedDifficulty)}
                                            disabled={loading}
                                        >
                                            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                                            按推荐难度再来一题
                                        </Button>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {/* Answer & Analysis */}
                    {showAnswer && (
                        <div className="space-y-4">
                            <Card className="bg-muted/40">
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-base text-emerald-700">{t.practice.correctAnswer}</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <MarkdownRenderer content={question.answerText} className="font-semibold" />
                                </CardContent>
                            </Card>

                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-base">{t.practice.detailedAnalysis}</CardTitle>
                                </CardHeader>
                                <CardContent>
                                    <MarkdownRenderer content={question.analysis} />
                                </CardContent>
                            </Card>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default function PracticePage() {
    return (
        <main className="p-4 md:p-6">
            <Suspense
                fallback={
                    <div className="flex justify-center py-16">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                }
            >
                <PracticeContent />
            </Suspense>
        </main>
    );
}
