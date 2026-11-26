"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";
import { ExamPaperDetail } from "@/types/api";

export default function ExamPaperPrintPage() {
    const params = useParams();
    const paperId = params.id as string;
    const [paper, setPaper] = useState<ExamPaperDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [showAnswers, setShowAnswers] = useState(true);
    const [showReasons, setShowReasons] = useState(false);

    useEffect(() => {
        if (!paperId) return;
        apiClient
            .get<ExamPaperDetail>(`/api/papers/${paperId}`)
            .then(setPaper)
            .catch(console.error)
            .finally(() => setLoading(false));
    }, [paperId]);

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!paper) {
        return <div className="p-8 text-center text-muted-foreground">未找到试卷</div>;
    }

    return (
        <div className="min-h-screen bg-white text-black">
            {/* Print Controls (hidden when printing) */}
            <div className="print:hidden sticky top-0 z-20 border-b bg-slate-50 px-4 py-3">
                <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
                    <Link href={`/papers/${paper.id}`}>
                        <Button variant="ghost" size="sm">
                            <ArrowLeft className="mr-1.5 h-4 w-4" />
                            返回试卷
                        </Button>
                    </Link>
                    <div className="flex flex-wrap items-center gap-4 text-sm">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={showAnswers}
                                onChange={(e) => setShowAnswers(e.target.checked)}
                            />
                            附带参考答案与解析
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={showReasons}
                                onChange={(e) => setShowReasons(e.target.checked)}
                            />
                            显示出题依据
                        </label>
                        <Button size="sm" onClick={() => window.print()}>
                            <Printer className="mr-1.5 h-4 w-4" />
                            打印 / 另存为 PDF
                        </Button>
                    </div>
                </div>
            </div>

            {/* A4 Paper Body */}
            <div className="max-w-3xl mx-auto px-8 py-8 space-y-6">
                <header className="text-center border-b-2 border-black pb-4 space-y-2">
                    <h1 className="text-2xl font-bold">{paper.title}</h1>
                    <div className="flex flex-wrap justify-center gap-6 text-xs text-slate-600">
                        <span>学科：{paper.subject || "综合"}</span>
                        <span>共 {paper.totalCount} 题 · 满分 {paper.totalScore} 分</span>
                        <span>姓名：____________</span>
                        <span>得分：______</span>
                    </div>
                </header>

                <section className="space-y-6">
                    {paper.items.map((item, idx) => (
                        <div key={item.id} className="break-inside-avoid space-y-2 pb-4 border-b border-dashed border-slate-300">
                            <div className="flex items-center justify-between text-xs text-slate-600">
                                <span className="font-bold text-sm text-black">
                                    第 {idx + 1} 题（{item.points} 分）
                                </span>
                                {item.knowledgePoints.length > 0 && (
                                    <span>考点：{item.knowledgePoints.join(" / ")}</span>
                                )}
                            </div>
                            {showReasons && item.targetReason && (
                                <p className="text-xs text-slate-500">派题依据：{item.targetReason}</p>
                            )}
                            <MarkdownRenderer content={item.questionText} className="text-sm leading-relaxed" />
                            <div className="h-20" />
                        </div>
                    ))}
                </section>

                {showAnswers && (
                    <section className="pt-6 border-t-2 border-black space-y-4 break-before-page">
                        <h2 className="text-lg font-bold text-center">参考答案与解析</h2>
                        {paper.items.map((item, idx) => (
                            <div key={item.id} className="break-inside-avoid space-y-1.5 pb-3 border-b border-slate-200 text-sm">
                                <p className="font-bold">第 {idx + 1} 题</p>
                                <div>
                                    <span className="font-semibold">答案：</span>
                                    <MarkdownRenderer content={item.answerText} />
                                </div>
                                <div>
                                    <span className="font-semibold">解析：</span>
                                    <MarkdownRenderer content={item.analysis} />
                                </div>
                            </div>
                        ))}
                    </section>
                )}
            </div>
        </div>
    );
}
