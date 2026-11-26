"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";
import { WrongAnswerStats } from "@/components/wrong-answer-stats";
import { PracticeStats } from "@/components/practice-stats";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";
import {
    BarChart3,
    TrendingUp,
    Activity,
    Brain,
    Sparkles,
    Clock,
    Target,
    AlertCircle,
    Loader2,
} from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { LearningProfileData } from "@/types/api";

function LearningPortraitPanel() {
    const [profile, setProfile] = useState<LearningProfileData | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        apiClient
            .get<LearningProfileData>("/api/learning/profile")
            .then(setProfile)
            .catch(console.error)
            .finally(() => setLoading(false));
    }, []);

    if (loading) {
        return (
            <div className="flex justify-center py-16">
                <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!profile) {
        return (
            <Card>
                <CardContent className="py-12 text-center text-muted-foreground">
                    暂无学情画像数据，录入错题并开始练习后将自动生成。
                </CardContent>
            </Card>
        );
    }

    return (
        <div className="space-y-6">
            {/* Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Card className="py-4">
                    <CardContent className="px-4">
                        <p className="text-xs text-muted-foreground">综合掌握度</p>
                        <p className="text-2xl font-bold text-primary mt-1">{profile.overallMastery}%</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            已掌握 {profile.masteredCount}/{profile.totalErrors} 题
                        </p>
                    </CardContent>
                </Card>
                <Card className="py-4">
                    <CardContent className="px-4">
                        <p className="text-xs text-muted-foreground">待复测错题</p>
                        <p className="text-2xl font-bold text-amber-600 mt-1">{profile.dueReviewCount}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">基于艾宾浩斯遗忘曲线</p>
                    </CardContent>
                </Card>
                <Card className="py-4">
                    <CardContent className="px-4">
                        <p className="text-xs text-muted-foreground">薄弱知识点</p>
                        <p className="text-2xl font-bold text-rose-600 mt-1">{profile.weakTags.length}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">系统优先强化目标</p>
                    </CardContent>
                </Card>
                <Card className="py-4">
                    <CardContent className="px-4">
                        <p className="text-xs text-muted-foreground">练习正确率</p>
                        <p className="text-2xl font-bold text-emerald-600 mt-1">{profile.practiceAccuracy}%</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            累计 {profile.practiceTotal} 次作答
                        </p>
                    </CardContent>
                </Card>
            </div>

            {/* Knowledge Mastery Matrix */}
            <Card>
                <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                        <Target className="h-5 w-5 text-primary" />
                        知识点掌握度画像（按薄弱优先级排序）
                    </CardTitle>
                    <Link href="/papers?strategy=weak_points">
                        <Button size="sm" variant="outline">
                            <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
                            一键靶向突破卷
                        </Button>
                    </Link>
                </CardHeader>
                <CardContent>
                    {profile.knowledge.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-6 text-center">
                            录入带知识点标签的错题后，这里会自动追踪每个考点的掌握度演进。
                        </p>
                    ) : (
                        <div className="space-y-3">
                            {profile.knowledge.slice(0, 15).map((k) => {
                                const levelStyle =
                                    k.level === "weak"
                                        ? { label: "薄弱", bar: "bg-rose-500", badge: "bg-rose-500/10 text-rose-700 border-rose-500/30" }
                                        : k.level === "developing"
                                            ? { label: "巩固中", bar: "bg-amber-500", badge: "bg-amber-500/10 text-amber-700 border-amber-500/30" }
                                            : { label: "已熟练", bar: "bg-emerald-500", badge: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30" };

                                return (
                                    <div key={k.tag} className="rounded-xl border p-3.5 space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="font-semibold text-sm truncate">{k.tag}</span>
                                                <Badge variant="outline" className={`text-[11px] ${levelStyle.badge}`}>
                                                    {levelStyle.label} · {k.score}%
                                                </Badge>
                                                <span className="text-xs text-muted-foreground">
                                                    错题 {k.errorCount} 道 · 练习 {k.practiceCorrect}/{k.practiceTotal}
                                                </span>
                                            </div>
                                            <Link href={`/papers?strategy=weak_points&tag=${encodeURIComponent(k.tag)}`}>
                                                <Button size="sm" variant="ghost" className="h-7 text-xs text-primary">
                                                    <Sparkles className="mr-1 h-3 w-3" />
                                                    靶向出卷
                                                </Button>
                                            </Link>
                                        </div>
                                        <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all ${levelStyle.bar}`}
                                                style={{ width: `${Math.max(4, Math.min(100, k.score))}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Bottom Grid: Due Reviews & Recurring Mistakes */}
            <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                    <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                        <CardTitle className="text-base flex items-center gap-2">
                            <Clock className="h-4 w-4 text-amber-600" />
                            到期 / 逾期待复测 ({profile.dueReviewCount})
                        </CardTitle>
                        {profile.dueReviewCount > 0 && (
                            <Link href="/papers?strategy=review_due">
                                <Button size="sm" variant="outline" className="h-7 text-xs">
                                    生成复测卷
                                </Button>
                            </Link>
                        )}
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                        {profile.dueReviews.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4 text-center">
                                今日待复习队列已清空，继续保持！
                            </p>
                        ) : (
                            profile.dueReviews.slice(0, 6).map((item) => (
                                <div
                                    key={item.errorItemId}
                                    className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate font-medium">{item.questionPreview || "错题复测"}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {item.subjectName || "错题"} ·{" "}
                                            {item.overdueDays > 0 ? `已逾期 ${item.overdueDays} 天` : "今日到期"}
                                        </p>
                                    </div>
                                    <Link href={`/practice?id=${item.errorItemId}`} className="shrink-0">
                                        <Button size="sm" variant="secondary" className="h-7 text-xs">
                                            举一反三
                                        </Button>
                                    </Link>
                                </div>
                            ))
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 text-rose-600" />
                            高频错因记忆（AI 出题会自动针对）
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                        {profile.recurringMistakes.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4 text-center">
                                暂未提炼出重复错因；录入带手写错解的题目后系统会自动归纳你的易错习惯。
                            </p>
                        ) : (
                            profile.recurringMistakes.map((m, idx) => (
                                <div key={idx} className="rounded-lg border bg-muted/30 p-3 text-sm leading-relaxed">
                                    {m}
                                </div>
                            ))
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}

export default function StatsPage() {
    const { t } = useLanguage();

    return (
        <main className="p-4 md:p-6">
            <div className="max-w-6xl mx-auto space-y-6">
                <div className="flex items-start gap-3">
                    <BackButton fallbackUrl="/" className="shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2 tracking-tight">
                            <BarChart3 className="h-7 w-7 text-primary" />
                            {t.stats?.headerTitle || "学情与统计中心"}
                        </h1>
                        <p className="text-sm sm:text-base text-muted-foreground">
                            {t.stats?.headerDesc || "查看 AI 知识掌握度画像、错题分布与练习趋势"}
                        </p>
                    </div>
                </div>

                <Tabs defaultValue="portrait" className="w-full">
                    <TabsList className="grid w-full grid-cols-3 mb-6">
                        <TabsTrigger value="portrait" className="flex items-center gap-1.5">
                            <Brain className="h-4 w-4" />
                            AI 学情画像
                        </TabsTrigger>
                        <TabsTrigger value="wrong" className="flex items-center gap-1.5">
                            <Activity className="h-4 w-4" />
                            {t.wrongAnswerStats?.title || "错题统计"}
                        </TabsTrigger>
                        <TabsTrigger value="practice" className="flex items-center gap-1.5">
                            <TrendingUp className="h-4 w-4" />
                            {t.stats?.title || "练习统计"}
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="portrait" className="space-y-4">
                        <LearningPortraitPanel />
                    </TabsContent>
                    <TabsContent value="wrong" className="space-y-4">
                        <WrongAnswerStats />
                    </TabsContent>
                    <TabsContent value="practice" className="space-y-4">
                        <PracticeStats />
                    </TabsContent>
                </Tabs>
            </div>
        </main>
    );
}
