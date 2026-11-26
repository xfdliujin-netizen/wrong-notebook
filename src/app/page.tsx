"use client";

import { useState, Suspense, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { UploadZone } from "@/components/upload-zone";
import { CorrectionEditor } from "@/components/correction-editor";
import { ImageCropper } from "@/components/image-cropper";
import { ParsedQuestion } from "@/lib/ai";
import { UserWelcome } from "@/components/user-welcome";
import { apiClient } from "@/lib/api-client";
import { AnalyzeResponse, LearningProfileData, Notebook, RuntimeConfig } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/contexts/LanguageContext";
import { processImageFile } from "@/lib/image-utils";
import {
    Upload,
    PenLine,
    FileText,
    Clock,
    Target,
    Sparkles,
    ArrowRight,
    FileEdit,
} from "lucide-react";
import { ProgressFeedback, ProgressStatus } from "@/components/ui/progress-feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { TextInputZone } from "@/components/text-input-zone";
import { DirectTextEditor } from "@/components/direct-text-editor";
import { useToast } from "@/components/ui/toast-provider";

function HomeContent() {
    const [step, setStep] = useState<"upload" | "review">("upload");
    const [analysisStep, setAnalysisStep] = useState<ProgressStatus>('idle');
    const [progress, setProgress] = useState(0);
    const [parsedData, setParsedData] = useState<ParsedQuestion | null>(null);
    const [currentImage, setCurrentImage] = useState<string | null>(null);
    const { t, language } = useLanguage();
    const toast = useToast();
    const searchParams = useSearchParams();
    const router = useRouter();
    const initialNotebookId = searchParams.get("notebook");
    const [notebooks, setNotebooks] = useState<{ id: string; name: string }[]>([]);
    const [autoSelectedNotebookId, setAutoSelectedNotebookId] = useState<string | null>(null);
    const [config, setConfig] = useState<RuntimeConfig | null>(null);
    const [learningProfile, setLearningProfile] = useState<LearningProfileData | null>(null);

    // Input mode: "image" for photo upload, "text" for AI solve, "direct" for manual entry
    const [inputMode, setInputMode] = useState<"image" | "text" | "direct">("image");

    // Cropper state
    const [croppingImage, setCroppingImage] = useState<string | null>(null);
    const [isCropperOpen, setIsCropperOpen] = useState(false);

    // Timeout Config
    const aiTimeout = config?.timeouts?.analyze || 180000;
    const safetyTimeout = aiTimeout + 10000;

    useEffect(() => {
        return () => {
            if (croppingImage) {
                URL.revokeObjectURL(croppingImage);
            }
        };
    }, [croppingImage]);

    useEffect(() => {
        apiClient.get<Notebook[]>("/api/notebooks")
            .then(data => setNotebooks(data))
            .catch(err => console.error("Failed to fetch notebooks:", err));

        apiClient.get<RuntimeConfig>("/api/runtime-config")
            .then(data => {
                setConfig(data);
                if (data.timeouts?.analyze) {
                    frontendLogger.info('[Config]', 'Loaded timeout settings', {
                        analyze: data.timeouts.analyze
                    });
                }
            })
            .catch(err => console.error("Failed to fetch config:", err));

        // 学情摘要静默加载，失败不影响录题主流程及单测
        apiClient.get<LearningProfileData>("/api/learning/profile")
            .then(data => setLearningProfile(data))
            .catch(() => {});
    }, []);

    useEffect(() => {
        let interval: NodeJS.Timeout;
        let timeout: NodeJS.Timeout;
        if (analysisStep !== 'idle') {
            setProgress(0);
            interval = setInterval(() => {
                setProgress(prev => {
                    if (prev >= 90) return prev;
                    return prev + Math.random() * 10;
                });
            }, 500);

            timeout = setTimeout(() => {
                console.warn('[Progress] Safety timeout triggered - resetting analysisStep');
                setAnalysisStep('idle');
            }, safetyTimeout);
        }
        return () => {
            clearInterval(interval);
            clearTimeout(timeout);
        };
    }, [analysisStep, safetyTimeout]);

    const onImageSelect = (file: File) => {
        const imageUrl = URL.createObjectURL(file);
        setCroppingImage(imageUrl);
        setIsCropperOpen(true);
    };

    const handleCropComplete = async (croppedBlob: Blob) => {
        setIsCropperOpen(false);
        const file = new File([croppedBlob], "cropped-image.jpg", { type: "image/jpeg" });
        handleAnalyze(file);
    };

    const resolveErrorMessage = (error: unknown): string => {
        const err = error as { data?: { message?: string }; message?: string; status?: number };
        let errorMessage = t.common?.messages?.analysisFailed || 'Analysis failed, please try again';
        const backendErrorType = err?.data?.message;
        if (backendErrorType && typeof backendErrorType === 'string') {
            if (t.errors && typeof t.errors === 'object' && backendErrorType in t.errors) {
                const mappedError = (t.errors as Record<string, unknown>)[backendErrorType];
                if (typeof mappedError === 'string') {
                    return mappedError;
                }
            }
            return backendErrorType;
        }
        if (err?.message) {
            if (err.message.includes('fetch') || err.message.includes('network')) {
                return t.errors?.AI_CONNECTION_FAILED || '网络连接失败';
            }
            if (typeof err.data === 'string') {
                errorMessage += ` (${err.status || 'Error'})`;
            }
        }
        return errorMessage;
    };

    const handleAnalyze = async (file: File) => {
        const startTime = Date.now();
        frontendLogger.info('[HomeAnalyze]', 'Starting analysis flow', {
            timeoutSettings: { apiTimeout: aiTimeout, safetyTimeout }
        });

        try {
            setAnalysisStep('compressing');
            const base64Image = await processImageFile(file);
            setCurrentImage(base64Image);

            setAnalysisStep('analyzing');
            const data = await apiClient.post<AnalyzeResponse>("/api/analyze", {
                imageBase64: base64Image,
                language: language,
                subjectId: initialNotebookId || autoSelectedNotebookId || undefined
            }, { timeout: aiTimeout });

            if (!data || typeof data !== 'object') {
                throw new Error('Invalid API response: data is null or not an object');
            }

            setAnalysisStep('processing');
            setProgress(100);

            if (data.subject) {
                const matchedNotebook = notebooks.find(n =>
                    n.name.includes(data.subject!) || data.subject!.includes(n.name)
                );
                if (matchedNotebook) {
                    setAutoSelectedNotebookId(matchedNotebook.id);
                }
            }
            setParsedData(data);
            setStep("review");
            frontendLogger.info('[HomeAnalyze]', 'Analysis completed successfully', {
                totalDuration: Date.now() - startTime
            });
        } catch (error: unknown) {
            frontendLogger.error('[HomeError]', 'Analysis failed', {
                errorDuration: Date.now() - startTime,
                error: error instanceof Error ? error.message : String(error)
            });
            toast.error(resolveErrorMessage(error));
        } finally {
            setAnalysisStep('idle');
        }
    };

    const handleSave = async (finalData: ParsedQuestion & { subjectId?: string }): Promise<void> => {
        try {
            await apiClient.post<{ id: string; duplicate?: boolean }>("/api/error-items", {
                ...finalData,
                originalImageUrl: currentImage || "",
            });

            setStep("upload");
            setParsedData(null);
            setCurrentImage(null);
            toast.success(t.common?.messages?.saveSuccess || 'Saved successfully!');

            if (finalData.subjectId) {
                router.push(`/notebooks/${finalData.subjectId}`);
            }
        } catch (error: unknown) {
            frontendLogger.error('[HomeSave]', 'Save failed', {
                errorMessage: error instanceof Error ? error.message : String(error),
            });
            toast.error(t.common?.messages?.saveFailed || 'Failed to save');
        }
    };

    const handleTextSubmit = async (questionText: string) => {
        try {
            setAnalysisStep('analyzing');
            const targetNotebookId = initialNotebookId || autoSelectedNotebookId;
            const matchedNotebook = targetNotebookId
                ? notebooks.find(n => n.id === targetNotebookId)
                : undefined;

            const result = await apiClient.post<{
                answerText: string;
                analysis: string;
                knowledgePoints: string[];
                wrongAnswerText: string;
                mistakeAnalysis: string;
                mistakeStatus: string;
            }>("/api/reanswer", {
                questionText,
                language,
                subject: matchedNotebook?.name || undefined,
            }, { timeout: aiTimeout });

            setAnalysisStep('processing');
            setProgress(100);

            const parsed: ParsedQuestion = {
                questionText,
                answerText: result.answerText,
                analysis: result.analysis,
                knowledgePoints: result.knowledgePoints || [],
                wrongAnswerText: result.wrongAnswerText || "",
                mistakeAnalysis: result.mistakeAnalysis || "",
                mistakeStatus: (result.mistakeStatus as ParsedQuestion["mistakeStatus"]) || "unknown",
                subject: "数学",
                requiresImage: false,
            };

            setCurrentImage(null);
            setParsedData(parsed);
            setStep("review");
        } catch (error: unknown) {
            frontendLogger.error('[HomeTextSubmit]', 'Analysis failed', {
                error: error instanceof Error ? error.message : String(error)
            });
            toast.error(resolveErrorMessage(error));
        } finally {
            setAnalysisStep('idle');
        }
    };

    const handleDirectSave = async (data: {
        questionText: string;
        answerText: string;
        analysis: string;
        wrongAnswerText: string;
        mistakeAnalysis: string;
        mistakeStatus: string;
        knowledgePoints: string[];
        subjectId: string;
        gradeSemester?: string;
        paperLevel?: string;
    }): Promise<void> => {
        try {
            setAnalysisStep('saving');
            await apiClient.post<{ id: string; duplicate?: boolean }>("/api/error-items", {
                questionText: data.questionText,
                answerText: data.answerText,
                analysis: data.analysis,
                wrongAnswerText: data.wrongAnswerText || null,
                mistakeAnalysis: data.mistakeAnalysis || null,
                mistakeStatus: data.mistakeStatus || "unknown",
                knowledgePoints: data.knowledgePoints,
                subjectId: data.subjectId,
                gradeSemester: data.gradeSemester,
                paperLevel: data.paperLevel,
                originalImageUrl: "",
            });

            setAnalysisStep('idle');
            toast.success(t.common?.messages?.saveSuccess || 'Saved successfully!');

            if (data.subjectId) {
                router.push(`/notebooks/${data.subjectId}`);
            }
        } catch (error: unknown) {
            frontendLogger.error('[HomeDirectSave]', 'Save failed', {
                errorMessage: error instanceof Error ? error.message : String(error),
            });
            setAnalysisStep('idle');
            toast.error(t.common?.messages?.saveFailed || 'Failed to save');
        }
    };

    const getProgressMessage = () => {
        switch (analysisStep) {
            case 'compressing': return t.common.progress?.compressing || "Compressing...";
            case 'uploading': return t.common.progress?.uploading || "Uploading...";
            case 'analyzing': return t.common.progress?.analyzing || "Analyzing...";
            case 'processing': return t.common.progress?.processing || "Processing...";
            case 'saving': return "保存中...";
            default: return "";
        }
    };

    const topWeakPoints = (learningProfile?.knowledge || [])
        .filter((k) => k.level !== 'proficient')
        .slice(0, 4);

    return (
        <main className="bg-background">
            <ProgressFeedback
                status={analysisStep}
                progress={progress}
                message={getProgressMessage()}
            />

            <div className="container mx-auto px-4 py-6 space-y-6 max-w-5xl md:px-6 md:py-8">
                {/* Compact Greeting + Primary AI Paper CTA */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <UserWelcome />
                    {!initialNotebookId && (
                        <div className="flex items-center gap-2 shrink-0">
                            <Link href="/papers">
                                <Button size="sm" className="gap-1.5">
                                    <Sparkles className="h-4 w-4" />
                                    {t.papers?.title || "AI 智能出卷"}
                                </Button>
                            </Link>
                            <Link href="/notebooks">
                                <Button size="sm" variant="outline">
                                    {t.app.viewNotebook}
                                </Button>
                            </Link>
                        </div>
                    )}
                </div>

                {/* Smart Learning Dashboard Strip */}
                {!initialNotebookId && step === "upload" && learningProfile && learningProfile.totalErrors > 0 && (
                    <div className="grid gap-3 md:grid-cols-3">
                        <Card className="py-4 gap-2 border-amber-200/70 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20">
                            <CardContent className="px-4 flex items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                                        <Clock className="h-3.5 w-3.5" />
                                        {t.dashboard?.dueReviews || "今日待复习"}
                                    </div>
                                    <div className="text-2xl font-bold tabular-nums">
                                        {learningProfile.dueReviewCount}
                                        <span className="ml-1 text-xs font-normal text-muted-foreground">题</span>
                                    </div>
                                </div>
                                <Link href="/papers?strategy=review_due">
                                    <Button size="sm" variant="outline" className="gap-1">
                                        {t.dashboard?.startReviewPaper || "智能复测"}
                                        <ArrowRight className="h-3.5 w-3.5" />
                                    </Button>
                                </Link>
                            </CardContent>
                        </Card>

                        <Card className="py-4 gap-2">
                            <CardContent className="px-4 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <Target className="h-3.5 w-3.5 text-rose-500" />
                                        {t.dashboard?.weakPoints || "薄弱知识点"}
                                    </span>
                                    <Link href="/papers?strategy=weak_points" className="text-xs text-primary hover:underline">
                                        {t.dashboard?.targetedPaper || "靶向出卷"} →
                                    </Link>
                                </div>
                                {topWeakPoints.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                        {topWeakPoints.map((kp) => (
                                            <Link key={kp.tag} href={`/papers?strategy=weak_points&tag=${encodeURIComponent(kp.tag)}`}>
                                                <Badge
                                                    variant="secondary"
                                                    className="cursor-pointer hover:bg-primary/15 text-xs gap-1"
                                                >
                                                    <span>{kp.tag}</span>
                                                    <span className="text-rose-600 dark:text-rose-400 font-semibold">{kp.score}%</span>
                                                </Badge>
                                            </Link>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-muted-foreground">
                                        {t.dashboard?.noWeakPoints || "暂无明显薄弱点"}
                                    </p>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="py-4 gap-2">
                            <CardContent className="px-4 flex items-center justify-between gap-3">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <FileText className="h-3.5 w-3.5 text-primary" />
                                        {t.dashboard?.overallMastery || "综合掌握度"}
                                    </div>
                                    <div className="flex items-baseline gap-2">
                                        <span className="text-2xl font-bold tabular-nums text-primary">
                                            {learningProfile.overallMastery}%
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {learningProfile.masteredCount}/{learningProfile.totalErrors} 已掌握
                                        </span>
                                    </div>
                                </div>
                                <Link href="/stats">
                                    <Button size="sm" variant="ghost" className="gap-1 text-xs">
                                        画像
                                        <ArrowRight className="h-3.5 w-3.5" />
                                    </Button>
                                </Link>
                            </CardContent>
                        </Card>
                    </div>
                )}

                {/* Quick Capture Section */}
                {step === "upload" && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="inline-flex rounded-xl bg-muted p-1 gap-1">
                                <button
                                    type="button"
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-all ${
                                        inputMode === "image"
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                    onClick={() => setInputMode("image")}
                                >
                                    <Upload className="h-4 w-4" />
                                    {t.app?.uploadImage || "拍照上传"}
                                </button>
                                <button
                                    type="button"
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-all ${
                                        inputMode === "text"
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                    onClick={() => setInputMode("text")}
                                >
                                    <PenLine className="h-4 w-4" />
                                    {t.app?.manualInput || "AI解题"}
                                </button>
                                <button
                                    type="button"
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-all ${
                                        inputMode === "direct"
                                            ? "bg-card text-foreground shadow-xs"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                    onClick={() => setInputMode("direct")}
                                >
                                    <FileEdit className="h-4 w-4" />
                                    直接录入
                                </button>
                            </div>
                        </div>

                        {inputMode === "image" ? (
                            <UploadZone onImageSelect={onImageSelect} isAnalyzing={analysisStep !== 'idle'} />
                        ) : inputMode === "text" ? (
                            <TextInputZone
                                onSubmit={handleTextSubmit}
                                isAnalyzing={analysisStep !== 'idle'}
                                defaultNotebookName={
                                    (initialNotebookId || autoSelectedNotebookId)
                                        ? notebooks.find(n => n.id === (initialNotebookId || autoSelectedNotebookId))?.name
                                        : undefined
                                }
                            />
                        ) : (
                            <DirectTextEditor
                                onSubmit={handleDirectSave}
                                defaultNotebookId={initialNotebookId || autoSelectedNotebookId || undefined}
                                defaultNotebookName={
                                    (initialNotebookId || autoSelectedNotebookId)
                                        ? notebooks.find(n => n.id === (initialNotebookId || autoSelectedNotebookId))?.name
                                        : undefined
                                }
                                isSaving={analysisStep === 'saving'}
                            />
                        )}
                    </div>
                )}

                {croppingImage && (
                    <ImageCropper
                        imageSrc={croppingImage}
                        open={isCropperOpen}
                        onClose={() => setIsCropperOpen(false)}
                        onCropComplete={handleCropComplete}
                    />
                )}

                {step === "review" && parsedData && (
                    <CorrectionEditor
                        initialData={parsedData}
                        onSave={handleSave}
                        onCancel={() => setStep("upload")}
                        imagePreview={currentImage}
                        initialSubjectId={initialNotebookId || autoSelectedNotebookId || undefined}
                        aiTimeout={aiTimeout}
                    />
                )}
            </div>
        </main>
    );
}

export default function Home() {
    return (
        <Suspense fallback={<div className="p-8 text-center text-muted-foreground">Loading...</div>}>
            <HomeContent />
        </Suspense>
    );
}
