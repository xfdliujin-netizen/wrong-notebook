"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { UploadZone } from "@/components/upload-zone";
import { CorrectionEditor } from "@/components/correction-editor";
import { ImageCropper } from "@/components/image-cropper";
import { ParsedQuestion } from "@/lib/ai";
import { apiClient } from "@/lib/api-client";
import { AnalyzeResponse, Notebook, RuntimeConfig } from "@/types/api";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { processImageFile } from "@/lib/image-utils";
import { ArrowLeft, Upload, PenLine, FileEdit } from "lucide-react";
import { ProgressFeedback, ProgressStatus } from "@/components/ui/progress-feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { TextInputZone } from "@/components/text-input-zone";
import { DirectTextEditor } from "@/components/direct-text-editor";
import { useToast } from "@/components/ui/toast-provider";

export default function AddErrorPage() {
    const params = useParams();
    const router = useRouter();
    const notebookId = params.id as string;
    const [step, setStep] = useState<"upload" | "review">("upload");
    const [analysisStep, setAnalysisStep] = useState<ProgressStatus>('idle');
    const [progress, setProgress] = useState(0);
    const [parsedData, setParsedData] = useState<ParsedQuestion | null>(null);
    const [currentImage, setCurrentImage] = useState<string | null>(null);
    const { t, language } = useLanguage();
    const toast = useToast();
    const [notebook, setNotebook] = useState<Notebook | null>(null);
    const [config, setConfig] = useState<RuntimeConfig | null>(null);

    const [inputMode, setInputMode] = useState<"image" | "text" | "direct">("image");
    const [croppingImage, setCroppingImage] = useState<string | null>(null);
    const [isCropperOpen, setIsCropperOpen] = useState(false);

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
        apiClient.get<Notebook>(`/api/notebooks/${notebookId}`)
            .then(data => setNotebook(data))
            .catch(err => {
                console.error("Failed to fetch notebook:", err);
                router.push("/notebooks");
            });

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
    }, [notebookId, router]);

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
        let errorMessage = t.common.messages?.analysisFailed || 'Analysis failed';
        const backendErrorType = err?.data?.message;
        if (backendErrorType && typeof backendErrorType === 'string') {
            if (t.errors && typeof t.errors === 'object' && backendErrorType in t.errors) {
                const mappedError = (t.errors as Record<string, unknown>)[backendErrorType];
                if (typeof mappedError === 'string') return mappedError;
            }
            return backendErrorType;
        }
        if (err?.message?.includes('fetch') || err?.message?.includes('network')) {
            return t.errors?.AI_CONNECTION_FAILED || '网络连接失败';
        }
        if (typeof err?.data === 'string') {
            errorMessage += ` (${err.status || 'Error'})`;
        }
        return errorMessage;
    };

    const handleAnalyze = async (file: File) => {
        try {
            setAnalysisStep('compressing');
            const base64Image = await processImageFile(file);
            setCurrentImage(base64Image);

            setAnalysisStep('analyzing');
            const data = await apiClient.post<AnalyzeResponse>("/api/analyze", {
                imageBase64: base64Image,
                language: language,
                subjectId: notebookId
            }, { timeout: aiTimeout });

            if (!data || typeof data !== 'object') {
                throw new Error('Invalid API response');
            }

            setAnalysisStep('processing');
            setProgress(100);
            setParsedData(data);
            setStep("review");
        } catch (error: unknown) {
            frontendLogger.error('[AddError]', 'Analysis failed', {
                error: error instanceof Error ? error.message : String(error)
            });
            toast.error(resolveErrorMessage(error));
        } finally {
            setAnalysisStep('idle');
        }
    };

    const handleTextSubmit = async (questionText: string) => {
        try {
            setAnalysisStep('analyzing');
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
                subject: notebook?.name || undefined,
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
            frontendLogger.error('[AddTextSubmit]', 'Analysis failed', {
                error: error instanceof Error ? error.message : String(error)
            });
            toast.error(resolveErrorMessage(error));
        } finally {
            setAnalysisStep('idle');
        }
    };

    const handleSave = async (finalData: ParsedQuestion & { subjectId?: string; gradeSemester?: string; paperLevel?: string }): Promise<void> => {
        try {
            await apiClient.post<{ id: string; duplicate?: boolean }>("/api/error-items", {
                ...finalData,
                originalImageUrl: currentImage || "",
                subjectId: notebookId,
            });
            toast.success(t.common.messages?.saveSuccess || 'Saved!');
            router.push(`/notebooks/${notebookId}`);
        } catch (error) {
            console.error(error);
            toast.error(t.common.messages?.saveFailed || 'Save failed');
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
                ...data,
                wrongAnswerText: data.wrongAnswerText || null,
                mistakeAnalysis: data.mistakeAnalysis || null,
                subjectId: data.subjectId || notebookId,
                originalImageUrl: "",
            });
            toast.success(t.common.messages?.saveSuccess || 'Saved!');
            router.push(`/notebooks/${data.subjectId || notebookId}`);
        } catch (error) {
            console.error(error);
            toast.error(t.common.messages?.saveFailed || 'Save failed');
        } finally {
            setAnalysisStep('idle');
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

    if (!notebook) {
        return (
            <div className="min-h-[60vh] flex items-center justify-center">
                <p className="text-muted-foreground">{t.common.loading}</p>
            </div>
        );
    }

    return (
        <main className="bg-background">
            <ProgressFeedback
                status={analysisStep}
                progress={progress}
                message={getProgressMessage()}
            />

            <div className="container mx-auto px-4 py-6 space-y-6 max-w-5xl md:px-6 md:py-8">
                <div className="flex items-center gap-3">
                    <Link href={`/notebooks/${notebookId}`}>
                        <Button variant="ghost" size="icon-sm">
                            <ArrowLeft className="h-4 w-4" />
                        </Button>
                    </Link>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-bold">{t.app.addError}</h1>
                        <p className="text-xs sm:text-sm text-muted-foreground">{notebook.name}</p>
                    </div>
                </div>

                {step === "upload" && (
                    <div className="space-y-4">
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
                                {t.app?.manualInput || "手动输入"}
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

                        {inputMode === "image" ? (
                            <UploadZone onImageSelect={onImageSelect} isAnalyzing={analysisStep !== 'idle'} />
                        ) : inputMode === "text" ? (
                            <TextInputZone
                                onSubmit={handleTextSubmit}
                                isAnalyzing={analysisStep !== 'idle'}
                                defaultNotebookName={notebook?.name}
                            />
                        ) : (
                            <DirectTextEditor
                                onSubmit={handleDirectSave}
                                defaultNotebookId={notebookId}
                                defaultNotebookName={notebook?.name}
                                isSaving={analysisStep === 'saving'}
                            />
                        )}
                    </div>
                )}

                {step === "review" && parsedData && (
                    <CorrectionEditor
                        initialData={parsedData}
                        imagePreview={currentImage}
                        onSave={handleSave}
                        onCancel={() => setStep("upload")}
                        initialSubjectId={notebookId}
                        aiTimeout={aiTimeout}
                    />
                )}
            </div>

            <ImageCropper
                imageSrc={croppingImage || ""}
                open={isCropperOpen}
                onClose={() => setIsCropperOpen(false)}
                onCropComplete={handleCropComplete}
            />
        </main>
    );
}
