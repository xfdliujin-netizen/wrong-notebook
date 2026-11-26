"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
    Sparkles,
    FileText,
    Clock,
    Target,
    Brain,
    Loader2,
    Printer,
    Trash2,
    ArrowRight,
    CheckCircle2,
    SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/api-client";
import {
    ExamPaperDetail,
    ExamPaperSummary,
    LearningProfileData,
    Notebook,
    PaperStrategy,
    PracticeDifficulty,
    RuntimeConfig,
} from "@/types/api";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/components/ui/toast-provider";
import { useConfirm } from "@/components/ui/confirm-dialog";

const STRATEGY_META: Record<PaperStrategy, { label: string; desc: string }> = {
    adaptive: {
        label: "智能自适应综合卷",
        desc: "综合薄弱知识点、历史错因与遗忘曲线，自动配比原题重测 + 靶向变式 + 综合拔高",
    },
    review_due: {
        label: "遗忘曲线到期复测",
        desc: "优先派发已到期或逾期的待复习错题与同源变式，防止知识遗忘",
    },
    weak_points: {
        label: "薄弱知识点靶向突破",
        desc: "锁定掌握度最低的高频易错考点，集中生成针对性变式强化训练",
    },
    custom: {
        label: "自选错题专项卷",
        desc: "基于你在错题本中勾选的特定错题，定制专属巩固与变式试卷",
    },
};

function PapersCenterContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { language } = useLanguage();
    const toast = useToast();
    const confirmDialog = useConfirm();

    const initialStrategy = (searchParams.get("strategy") as PaperStrategy) || "adaptive";
    const initialSubjectId = searchParams.get("subjectId") || "";
    const initialTag = searchParams.get("tag") || "";
    const initialIds = (searchParams.get("ids") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

    const [strategy, setStrategy] = useState<PaperStrategy>(
        ["adaptive", "review_due", "weak_points", "custom"].includes(initialStrategy)
            ? initialStrategy
            : "adaptive"
    );
    const [subjectId, setSubjectId] = useState<string>(initialSubjectId);
    const [focusTag, setFocusTag] = useState<string>(initialTag);
    const [selectedErrorIds] = useState<string[]>(initialIds);
    const [count, setCount] = useState<number>(initialIds.length > 0 ? Math.max(3, Math.min(12, initialIds.length)) : 6);
    const [difficulty, setDifficulty] = useState<"adaptive" | PracticeDifficulty>("adaptive");
    const [customTitle, setCustomTitle] = useState<string>("");

    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [profile, setProfile] = useState<LearningProfileData | null>(null);
    const [papers, setPapers] = useState<ExamPaperSummary[]>([]);
    const [config, setConfig] = useState<RuntimeConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [generating, setGenerating] = useState(false);

    useEffect(() => {
        Promise.all([
            apiClient.get<Notebook[]>("/api/notebooks").catch(() => []),
            apiClient.get<LearningProfileData>("/api/learning/profile").catch(() => null),
            apiClient.get<{ papers: ExamPaperSummary[] }>("/api/papers").catch(() => ({ papers: [] })),
            apiClient.get<RuntimeConfig>("/api/runtime-config").catch(() => null),
        ])
            .then(([nbs, prof, paperRes, cfg]) => {
                setNotebooks(nbs);
                setProfile(prof);
                setPapers(paperRes.papers || []);
                setConfig(cfg);
            })
            .finally(() => setLoading(false));
    }, []);

    const handleGenerate = async () => {
        if (strategy === "custom" && selectedErrorIds.length === 0) {
            toast.warning("自选专项卷需要先在错题本中勾选错题，已为你切换到智能自适应卷或请先去错题本选择");
            return;
        }
        setGenerating(true);
        try {
            const timeout = Math.max(config?.timeouts?.analyze || 180000, 180000);
            const created = await apiClient.post<ExamPaperDetail>(
                "/api/papers",
                {
                    strategy,
                    subjectId: subjectId || undefined,
                    count,
                    difficulty,
                    title: customTitle.trim() || undefined,
                    tag: focusTag.trim() || undefined,
                    errorItemIds: strategy === "custom" ? selectedErrorIds : undefined,
                    language,
                },
                { timeout }
            );
            toast.success("AI 试卷已生成并派发！");
            router.push(`/papers/${created.id}`);
        } catch (err: unknown) {
            console.error(err);
            const apiErr = err as { data?: { message?: string }; message?: string };
            toast.error(apiErr.data?.message || apiErr.message || "生成试卷失败，请检查 AI 配置或稍后重试");
        } finally {
            setGenerating(false);
        }
    };

    const handleDeletePaper = async (paper: ExamPaperSummary) => {
        const ok = await confirmDialog({
            title: "删除试卷",
            description: `确定要删除试卷「${paper.title}」吗？删除后无法恢复。`,
            confirmText: "删除",
            cancelText: "取消",
            variant: "destructive",
        });
        if (!ok) return;
        try {
            await apiClient.delete(`/api/papers/${paper.id}`);
            setPapers((prev) => prev.filter((p) => p.id !== paper.id));
            toast.success("试卷已删除");
        } catch (err) {
            console.error(err);
            toast.error("删除失败");
        }
    };

    return (
        <main className="p-4 md:p-6">
            <div className="max-w-6xl mx-auto space-y-6">
                {/* Header */}
                <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                        <Brain className="h-3.5 w-3.5" />
                        自我学习闭环 · 个性化派卷引擎
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">AI 智能出卷中心</h1>
                    <p className="text-sm sm:text-base text-muted-foreground">
                        结合你的薄弱知识点画像、历史错因与艾宾浩斯遗忘曲线，自动配比派发个性化试卷；交卷后自动反哺掌握度并排期下次复习。
                    </p>
                </div>

                {/* Learning Portrait Quick Strip */}
                {profile && (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <Card className="py-4">
                            <CardContent className="px-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-muted-foreground">综合掌握度</p>
                                    <p className="text-2xl font-bold text-primary">{profile.overallMastery}%</p>
                                </div>
                                <Brain className="h-7 w-7 text-primary/30" />
                            </CardContent>
                        </Card>
                        <Card className="py-4">
                            <CardContent className="px-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-muted-foreground">到期 / 逾期待复测</p>
                                    <p className="text-2xl font-bold text-amber-600">{profile.dueReviewCount}</p>
                                </div>
                                <Clock className="h-7 w-7 text-amber-500/30" />
                            </CardContent>
                        </Card>
                        <Card className="py-4">
                            <CardContent className="px-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-muted-foreground">薄弱知识点</p>
                                    <p className="text-2xl font-bold text-rose-600">{profile.weakTags.length}</p>
                                </div>
                                <Target className="h-7 w-7 text-rose-500/30" />
                            </CardContent>
                        </Card>
                        <Card className="py-4">
                            <CardContent className="px-4 flex items-center justify-between">
                                <div>
                                    <p className="text-xs text-muted-foreground">练习正确率</p>
                                    <p className="text-2xl font-bold text-emerald-600">{profile.practiceAccuracy}%</p>
                                </div>
                                <CheckCircle2 className="h-7 w-7 text-emerald-500/30" />
                            </CardContent>
                        </Card>
                    </div>
                )}

                {/* Generator Console */}
                <Card className="border-primary/25 shadow-sm">
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <SlidersHorizontal className="h-5 w-5 text-primary" />
                            配置并派发新试卷
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-5">
                        {/* Strategy Selection */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {(Object.keys(STRATEGY_META) as PaperStrategy[]).map((key) => {
                                const active = strategy === key;
                                const isCustomEmpty = key === "custom" && selectedErrorIds.length === 0;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setStrategy(key)}
                                        className={`text-left rounded-xl border p-3.5 transition-all ${
                                            active
                                                ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                                                : "hover:border-primary/40 bg-card"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-2 mb-1">
                                            <span className="font-semibold text-sm">{STRATEGY_META[key].label}</span>
                                            {key === "custom" && selectedErrorIds.length > 0 && (
                                                <Badge variant="default" className="text-[11px]">
                                                    已选 {selectedErrorIds.length} 题
                                                </Badge>
                                            )}
                                        </div>
                                        <p className="text-xs text-muted-foreground leading-relaxed">
                                            {isCustomEmpty
                                                ? "请先在错题本中开启“多选”勾选错题，再一键进入此模式"
                                                : STRATEGY_META[key].desc}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Weak tags quick-pick */}
                        {profile && profile.weakTags.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="text-muted-foreground font-medium">快速锁定薄弱考点：</span>
                                {profile.weakTags.slice(0, 8).map((tag) => (
                                    <Badge
                                        key={tag}
                                        variant={focusTag === tag ? "default" : "outline"}
                                        className="cursor-pointer hover:bg-primary/10"
                                        onClick={() => {
                                            if (focusTag === tag) {
                                                setFocusTag("");
                                            } else {
                                                setFocusTag(tag);
                                                setStrategy("weak_points");
                                            }
                                        }}
                                    >
                                        {tag}
                                    </Badge>
                                ))}
                            </div>
                        )}

                        {/* Controls Row */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-muted-foreground">学科 / 错题本范围</label>
                                <select
                                    value={subjectId}
                                    onChange={(e) => setSubjectId(e.target.value)}
                                    className="w-full h-9 rounded-md border bg-background px-3 text-sm"
                                >
                                    <option value="">全部错题本</option>
                                    {notebooks.map((nb) => (
                                        <option key={nb.id} value={nb.id}>
                                            {nb.name} ({nb._count?.errorItems || 0})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-muted-foreground">题目数量</label>
                                <div className="flex gap-1.5">
                                    {[4, 6, 8, 10].map((n) => (
                                        <Button
                                            key={n}
                                            type="button"
                                            size="sm"
                                            variant={count === n ? "default" : "outline"}
                                            className="flex-1 h-9"
                                            onClick={() => setCount(n)}
                                        >
                                            {n} 题
                                        </Button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-muted-foreground">难度模式</label>
                                <select
                                    value={difficulty}
                                    onChange={(e) => setDifficulty(e.target.value as "adaptive" | PracticeDifficulty)}
                                    className="w-full h-9 rounded-md border bg-background px-3 text-sm"
                                >
                                    <option value="adaptive">智能匹配（随掌握度自适应）</option>
                                    <option value="easy">基础巩固</option>
                                    <option value="medium">标准难度</option>
                                    <option value="hard">进阶拔高</option>
                                    <option value="harder">压轴挑战</option>
                                </select>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-xs font-medium text-muted-foreground">自定义试卷标题（可选）</label>
                                <Input
                                    value={customTitle}
                                    onChange={(e) => setCustomTitle(e.target.value)}
                                    placeholder="留空则由系统自动命名"
                                    className="h-9"
                                />
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t">
                            <p className="text-xs text-muted-foreground">
                                {focusTag ? `当前锁定靶向考点：「${focusTag}」` : "系统将自动避开近期已练过的重复变式题"}
                            </p>
                            <Button size="lg" onClick={handleGenerate} disabled={generating} className="min-w-[200px]">
                                {generating ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        AI 正在组卷派发中...
                                    </>
                                ) : (
                                    <>
                                        <Sparkles className="mr-2 h-4 w-4" />
                                        AI 生成并派发试卷
                                    </>
                                )}
                            </Button>
                        </div>
                    </CardContent>
                </Card>

                {/* History Papers */}
                <div className="space-y-3">
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                        <FileText className="h-5 w-5 text-primary" />
                        历史派发试卷 ({papers.length})
                    </h2>

                    {loading ? (
                        <div className="grid gap-3 md:grid-cols-2">
                            {[1, 2].map((i) => (
                                <div key={i} className="h-32 rounded-xl border bg-card/60 animate-pulse p-5" />
                            ))}
                        </div>
                    ) : papers.length === 0 ? (
                        <div className="text-center py-12 px-4 border-2 border-dashed rounded-2xl bg-card/40">
                            <p className="text-sm text-muted-foreground">
                                还没有生成过 AI 试卷，点击上方按钮一键派发你的第一套自适应巩固卷吧！
                            </p>
                        </div>
                    ) : (
                        <div className="grid gap-3 md:grid-cols-2">
                            {papers.map((paper) => {
                                const isDone = paper.status === "completed";
                                return (
                                    <Card key={paper.id} className="hover:border-primary/40 transition-all">
                                        <CardContent className="p-5 space-y-3">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0 space-y-1">
                                                    <Link
                                                        href={`/papers/${paper.id}`}
                                                        className="font-semibold text-base hover:text-primary transition-colors line-clamp-1"
                                                    >
                                                        {paper.title}
                                                    </Link>
                                                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                                        <Badge variant={isDone ? "default" : "secondary"} className={isDone ? "bg-emerald-600" : ""}>
                                                            {isDone ? "已完成" : paper.status === "in_progress" ? "作答中" : "待作答"}
                                                        </Badge>
                                                        <span>{paper.totalCount} 题</span>
                                                        <span>·</span>
                                                        <span>{new Date(paper.createdAt).toLocaleDateString()}</span>
                                                    </div>
                                                </div>
                                                {isDone && paper.earnedScore !== null && paper.earnedScore !== undefined && (
                                                    <div className="text-right shrink-0">
                                                        <span className="text-xl font-bold text-primary">{paper.earnedScore}</span>
                                                        <span className="text-xs text-muted-foreground">/{paper.totalScore}</span>
                                                    </div>
                                                )}
                                            </div>

                                            {paper.targetTags.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {paper.targetTags.slice(0, 4).map((tag) => (
                                                        <Badge key={tag} variant="outline" className="text-xs">
                                                            {tag}
                                                        </Badge>
                                                    ))}
                                                </div>
                                            )}

                                            <div className="flex items-center justify-between pt-2 border-t">
                                                <div className="flex items-center gap-1">
                                                    <Link href={`/papers/${paper.id}/print`}>
                                                        <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs">
                                                            <Printer className="mr-1 h-3.5 w-3.5" />
                                                            打印 A4
                                                        </Button>
                                                    </Link>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-8 px-2.5 text-xs text-destructive hover:text-destructive"
                                                        onClick={() => handleDeletePaper(paper)}
                                                    >
                                                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                                                        删除
                                                    </Button>
                                                </div>
                                                <Link href={`/papers/${paper.id}`}>
                                                    <Button size="sm" variant={isDone ? "outline" : "default"} className="h-8">
                                                        {isDone ? "查看解析" : "开始作答"}
                                                        <ArrowRight className="ml-1 h-3.5 w-3.5" />
                                                    </Button>
                                                </Link>
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </main>
    );
}

export default function PapersPage() {
    return (
        <Suspense
            fallback={
                <div className="flex justify-center py-16">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
            }
        >
            <PapersCenterContent />
        </Suspense>
    );
}
