"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
    ArrowLeft,
    Printer,
    Send,
    Loader2,
    CheckCircle2,
    XCircle,
    Sparkles,
    BookPlus,
    CalendarClock,
    Brain,
    Eye,
    EyeOff,
    ThumbsUp,
    HelpCircle,
    AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";
import {
    ExamPaperDetail,
    ExamPaperItemDetail,
    LearningOutcomeUpdate,
    SelfRating,
    SubmitPaperResponse,
} from "@/types/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/components/ui/toast-provider";

const ITEM_TYPE_LABEL: Record<string, { text: string; color: string }> = {
    review_original: { text: "原题重测", color: "bg-amber-500/15 text-amber-700 border-amber-500/30" },
    targeted_variant: { text: "靶向变式", color: "bg-primary/15 text-primary border-primary/30" },
    challenge_synthesis: { text: "综合拔高", color: "bg-purple-500/15 text-purple-700 border-purple-500/30" },
};

interface DraftAnswer {
    userAnswer: string;
    userNotes: string;
    selfRating?: SelfRating;
}

export default function ExamPaperDetailPage() {
    const params = useParams();
    const router = useRouter();
    const paperId = params.id as string;
    const { language } = useLanguage();
    const toast = useToast();

    const [paper, setPaper] = useState<ExamPaperDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
    const [useAiGrading, setUseAiGrading] = useState(true);
    const [autoSaveWrong, setAutoSaveWrong] = useState(true);
    const [learningUpdates, setLearningUpdates] = useState<LearningOutcomeUpdate[]>([]);
    const [savingItemId, setSavingItemId] = useState<string | null>(null);
    const [expandedImages, setExpandedImages] = useState<Set<string>>(new Set());

    useEffect(() => {
        if (!paperId) return;
        apiClient
            .get<ExamPaperDetail>(`/api/papers/${paperId}`)
            .then((data) => {
                setPaper(data);
                const init: Record<string, DraftAnswer> = {};
                data.items.forEach((item) => {
                    init[item.id] = {
                        userAnswer: item.userAnswer || "",
                        userNotes: item.userNotes || "",
                        selfRating:
                            item.selfRating === "mastered" ||
                            item.selfRating === "partial" ||
                            item.selfRating === "still_confused"
                                ? item.selfRating
                                : undefined,
                    };
                });
                setDrafts(init);
            })
            .catch((err) => {
                console.error(err);
                toast.error("加载试卷失败");
                router.push("/papers");
            })
            .finally(() => setLoading(false));
    }, [paperId]);

    const updateDraft = (itemId: string, patch: Partial<DraftAnswer>) => {
        setDrafts((prev) => ({
            ...prev,
            [itemId]: {
                ...(prev[itemId] || { userAnswer: "", userNotes: "" }),
                ...patch,
            },
        }));
    };

    const handleSubmitPaper = async () => {
        if (!paper) return;
        setSubmitting(true);
        try {
            const answers = paper.items.map((item) => {
                const d = drafts[item.id] || { userAnswer: "", userNotes: "" };
                return {
                    itemId: item.id,
                    userAnswer: d.userAnswer,
                    userNotes: d.userNotes,
                    selfRating: d.selfRating,
                };
            });

            const res = await apiClient.post<SubmitPaperResponse>(
                `/api/papers/${paper.id}/submit`,
                {
                    answers,
                    useAiGrading,
                    autoSaveWrongToNotebook: autoSaveWrong,
                    completePaper: true,
                    language,
                },
                { timeout: 240000 }
            );

            setPaper(res.paper);
            setLearningUpdates(res.learningUpdates || []);
            toast.success(
                `交卷完成！得分 ${res.paper.earnedScore ?? 0}/${res.paper.totalScore}` +
                    (res.savedErrorIds.length > 0 ? `，已自动收录 ${res.savedErrorIds.length} 道错题` : "")
            );
            window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (err: unknown) {
            console.error(err);
            const apiErr = err as { data?: { message?: string } };
            toast.error(apiErr.data?.message || "交卷批改失败，请重试");
        } finally {
            setSubmitting(false);
        }
    };

    const handleSaveToNotebook = async (item: ExamPaperItemDetail) => {
        if (!paper) return;
        setSavingItemId(item.id);
        try {
            const res = await apiClient.post<{ errorItemId: string }>(
                `/api/papers/${paper.id}/items/${item.id}/save-error`,
                {}
            );
            setPaper((prev) =>
                prev
                    ? {
                          ...prev,
                          items: prev.items.map((it) =>
                              it.id === item.id ? { ...it, savedToErrorId: res.errorItemId } : it
                          ),
                      }
                    : prev
            );
            toast.success("已一键收入错题本，将纳入后续复习循环");
        } catch (err) {
            console.error(err);
            toast.error("收入错题本失败");
        } finally {
            setSavingItemId(null);
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center py-20">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!paper) return null;

    const isCompleted = paper.status === "completed";

    return (
        <main className="p-4 md:p-6">
            <div className="max-w-4xl mx-auto space-y-6 pb-24">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <Link href="/papers">
                            <Button variant="ghost" size="icon" className="shrink-0 mt-0.5">
                                <ArrowLeft className="h-4 w-4" />
                            </Button>
                        </Link>
                        <div className="min-w-0 space-y-1.5">
                            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{paper.title}</h1>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <Badge variant={isCompleted ? "default" : "secondary"} className={isCompleted ? "bg-emerald-600" : ""}>
                                    {isCompleted ? "已完成批改" : "在线作答中"}
                                </Badge>
                                <span>共 {paper.totalCount} 题 · 满分 {paper.totalScore} 分</span>
                                {paper.targetTags.slice(0, 4).map((tag) => (
                                    <Badge key={tag} variant="outline" className="text-xs">
                                        {tag}
                                    </Badge>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <Link href={`/papers/${paper.id}/print`}>
                            <Button variant="outline" size="sm">
                                <Printer className="mr-1.5 h-4 w-4" />
                                打印 A4 试卷
                            </Button>
                        </Link>
                    </div>
                </div>

                {/* Score & Learning Loop Summary Banner (when completed) */}
                {isCompleted && (
                    <Card className="border-primary/30 bg-primary/5">
                        <CardContent className="p-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-4">
                                <div className="space-y-1">
                                    <p className="text-xs font-medium text-primary flex items-center gap-1.5">
                                        <Brain className="h-4 w-4" />
                                        本次作答已反哺你的学情画像与遗忘曲线
                                    </p>
                                    <h2 className="text-lg font-bold">
                                        得分 {paper.earnedScore ?? 0} / {paper.totalScore}（答对 {paper.correctCount}/{paper.totalCount} 题）
                                    </h2>
                                </div>
                                <Link href="/papers">
                                    <Button size="sm">
                                        <Sparkles className="mr-1.5 h-4 w-4" />
                                        再生成一套巩固卷
                                    </Button>
                                </Link>
                            </div>

                            {learningUpdates.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-2 border-t text-xs">
                                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                                        <CalendarClock className="h-3.5 w-3.5 text-primary" />
                                        已自动校准 {learningUpdates.length} 道原错题的掌握度与下次复习排期
                                    </span>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}

                {/* Question List */}
                <div className="space-y-5">
                    {paper.items.map((item, idx) => {
                        const typeMeta = ITEM_TYPE_LABEL[item.itemType] || {
                            text: item.itemType,
                            color: "bg-muted text-muted-foreground",
                        };
                        const draft = drafts[item.id] || { userAnswer: "", userNotes: "" };
                        const imgOpen = expandedImages.has(item.id);

                        return (
                            <Card key={item.id} className="overflow-hidden">
                                <CardHeader className="pb-3 bg-muted/25 border-b">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs font-bold">
                                                {idx + 1}
                                            </span>
                                            <Badge variant="outline" className={`text-xs ${typeMeta.color}`}>
                                                {typeMeta.text}
                                            </Badge>
                                            <Badge variant="secondary" className="text-xs">
                                                {item.points} 分
                                            </Badge>
                                            {item.knowledgePoints.slice(0, 3).map((kp) => (
                                                <Badge key={kp} variant="outline" className="text-xs font-normal">
                                                    {kp}
                                                </Badge>
                                            ))}
                                        </div>

                                        {isCompleted && (
                                            <div className="flex items-center gap-1.5 text-sm font-semibold">
                                                {item.isCorrect ? (
                                                    <span className="inline-flex items-center gap-1 text-emerald-600">
                                                        <CheckCircle2 className="h-4 w-4" />+{item.earnedPoints ?? item.points} 分
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 text-rose-600">
                                                        <XCircle className="h-4 w-4" />
                                                        {item.earnedPoints ?? 0} / {item.points} 分
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {item.targetReason && (
                                        <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
                                            <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                                            <span>
                                                <strong className="text-foreground">AI 派题依据：</strong>
                                                {item.targetReason}
                                            </span>
                                        </p>
                                    )}
                                </CardHeader>

                                <CardContent className="p-5 space-y-4">
                                    <MarkdownRenderer content={item.questionText} className="font-medium leading-relaxed" />

                                    {item.originalImageUrl && (
                                        <div>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-8 text-xs text-muted-foreground"
                                                onClick={() =>
                                                    setExpandedImages((prev) => {
                                                        const next = new Set(prev);
                                                        if (next.has(item.id)) next.delete(item.id);
                                                        else next.add(item.id);
                                                        return next;
                                                    })
                                                }
                                            >
                                                {imgOpen ? <EyeOff className="mr-1.5 h-3.5 w-3.5" /> : <Eye className="mr-1.5 h-3.5 w-3.5" />}
                                                {imgOpen ? "隐藏原题图" : "查看原题图"}
                                            </Button>
                                            {imgOpen && (
                                                <img
                                                    src={item.originalImageUrl}
                                                    alt="原题图片"
                                                    className="mt-2 max-h-80 rounded-lg border object-contain"
                                                />
                                            )}
                                        </div>
                                    )}

                                    {/* Answer Input or Review */}
                                    {!isCompleted ? (
                                        <div className="space-y-3 pt-2 border-t">
                                            <Input
                                                placeholder="输入本题答案..."
                                                value={draft.userAnswer}
                                                onChange={(e) => updateDraft(item.id, { userAnswer: e.target.value })}
                                            />
                                            <Textarea
                                                placeholder="解题步骤或草稿思路（可选）..."
                                                rows={2}
                                                value={draft.userNotes}
                                                onChange={(e) => updateDraft(item.id, { userNotes: e.target.value })}
                                            />
                                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                                <span className="text-muted-foreground">快速自评（可选，优先于自动判分）：</span>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant={draft.selfRating === "mastered" ? "default" : "outline"}
                                                    className={`h-7 text-xs ${draft.selfRating === "mastered" ? "bg-emerald-600" : ""}`}
                                                    onClick={() =>
                                                        updateDraft(item.id, {
                                                            selfRating: draft.selfRating === "mastered" ? undefined : "mastered",
                                                        })
                                                    }
                                                >
                                                    <ThumbsUp className="mr-1 h-3 w-3" />会做
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant={draft.selfRating === "partial" ? "default" : "outline"}
                                                    className="h-7 text-xs"
                                                    onClick={() =>
                                                        updateDraft(item.id, {
                                                            selfRating: draft.selfRating === "partial" ? undefined : "partial",
                                                        })
                                                    }
                                                >
                                                    <HelpCircle className="mr-1 h-3 w-3" />有点模糊
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant={draft.selfRating === "still_confused" ? "destructive" : "outline"}
                                                    className="h-7 text-xs"
                                                    onClick={() =>
                                                        updateDraft(item.id, {
                                                            selfRating: draft.selfRating === "still_confused" ? undefined : "still_confused",
                                                        })
                                                    }
                                                >
                                                    <AlertTriangle className="mr-1 h-3 w-3" />不会做
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-3 pt-3 border-t text-sm">
                                            <div className="rounded-lg bg-muted/40 p-3 space-y-1">
                                                <p className="text-xs text-muted-foreground">你的作答：</p>
                                                <p className="font-medium">{item.userAnswer || "（未作答）"}</p>
                                                {item.aiFeedback && (
                                                    <p className="text-xs text-amber-700 pt-1 whitespace-pre-wrap">
                                                        <strong>AI 批改反馈：</strong>
                                                        {item.aiFeedback}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1.5">
                                                <p className="text-xs font-semibold text-emerald-700">参考答案</p>
                                                <MarkdownRenderer content={item.answerText} className="font-semibold" />
                                            </div>

                                            <div className="rounded-lg border p-3 space-y-1.5">
                                                <p className="text-xs font-semibold text-muted-foreground">详细解析</p>
                                                <MarkdownRenderer content={item.analysis} />
                                            </div>

                                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                                {item.sourceErrorId ? (
                                                    <Link href={`/error-items/${item.sourceErrorId}`}>
                                                        <Button variant="link" size="sm" className="h-auto p-0 text-xs">
                                                            查看关联原错题 →
                                                        </Button>
                                                    </Link>
                                                ) : (
                                                    <span />
                                                )}

                                                {item.itemType !== "review_original" && (
                                                    item.savedToErrorId ? (
                                                        <Link href={`/error-items/${item.savedToErrorId}`}>
                                                            <Badge variant="secondary" className="cursor-pointer">
                                                                ✓ 已收入错题本（点击查看）
                                                            </Badge>
                                                        </Link>
                                                    ) : (
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={savingItemId === item.id}
                                                            onClick={() => handleSaveToNotebook(item)}
                                                        >
                                                            {savingItemId === item.id ? (
                                                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <BookPlus className="mr-1.5 h-3.5 w-3.5" />
                                                            )}
                                                            一键收入错题本
                                                        </Button>
                                                    )
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>

                {/* Sticky Submit Bar */}
                {!isCompleted && (
                    <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 z-40 border-t bg-card/95 backdrop-blur-md p-3.5 shadow-lg">
                        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-4 text-xs">
                                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={useAiGrading}
                                        onChange={(e) => setUseAiGrading(e.target.checked)}
                                        className="accent-primary"
                                    />
                                    启用 AI 语义批改
                                </label>
                                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={autoSaveWrong}
                                        onChange={(e) => setAutoSaveWrong(e.target.checked)}
                                        className="accent-primary"
                                    />
                                    做错的变式/拔高题自动收入错题本
                                </label>
                            </div>
                            <Button onClick={handleSubmitPaper} disabled={submitting} size="default">
                                {submitting ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        批改并更新知识画像中...
                                    </>
                                ) : (
                                    <>
                                        <Send className="mr-2 h-4 w-4" />
                                        交卷并批改
                                    </>
                                )}
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </main>
    );
}
