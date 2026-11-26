"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";
import { Plus, Pencil, Sparkles } from "lucide-react";
import Link from "next/link";
import { ErrorList } from "@/components/error-list";
import { RenameNotebookDialog } from "@/components/rename-notebook-dialog";
import { Notebook } from "@/types/api";
import { apiClient } from "@/lib/api-client";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/components/ui/toast-provider";

export default function NotebookDetailPage() {
    const params = useParams();
    const router = useRouter();
    const { t } = useLanguage();
    const toast = useToast();
    const [notebook, setNotebook] = useState<Notebook | null>(null);
    const [loading, setLoading] = useState(true);
    const [renameDialogOpen, setRenameDialogOpen] = useState(false);

    useEffect(() => {
        if (params.id) {
            fetchNotebook(params.id as string);
        }
    }, [params.id]);

    const fetchNotebook = async (id: string) => {
        try {
            const data = await apiClient.get<Notebook>(`/api/notebooks/${id}`);
            setNotebook(data);
        } catch (error) {
            console.error("Failed to fetch notebook:", error);
            toast.error(t.notebooks?.notFound || "Notebook not found");
            router.push("/notebooks");
        } finally {
            setLoading(false);
        }
    };

    const handleRename = async (name: string) => {
        if (!notebook) return;
        const updated = await apiClient.put<Notebook>(`/api/notebooks/${notebook.id}`, { name });
        setNotebook(updated);
        toast.success("重命名成功");
    };

    if (loading) {
        return (
            <div className="min-h-[60vh] flex items-center justify-center">
                <p className="text-muted-foreground">{t.common.loading}</p>
            </div>
        );
    }

    if (!notebook) return null;

    return (
        <main className="p-4 md:p-6">
            <div className="max-w-6xl mx-auto space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <BackButton fallbackUrl="/notebooks" className="shrink-0 mt-0.5" />
                        <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight truncate">{notebook.name}</h1>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    onClick={() => setRenameDialogOpen(true)}
                                    title={t.notebooks?.rename || "Rename"}
                                >
                                    <Pencil className="h-4 w-4" />
                                </Button>
                            </div>
                            <p className="text-muted-foreground text-sm sm:text-base">
                                {(t.notebooks?.totalErrors || "Total {count} errors").replace(
                                    "{count}",
                                    (notebook._count?.errorItems || 0).toString()
                                )}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Link href={`/papers?subjectId=${notebook.id}`}>
                            <Button variant="outline" size="sm">
                                <Sparkles className="mr-1.5 h-4 w-4 text-primary" />
                                AI 智能出卷
                            </Button>
                        </Link>
                        <Link href={`/notebooks/${notebook.id}/add`}>
                            <Button size="sm">
                                <Plus className="mr-1.5 h-4 w-4" />
                                {t.notebooks?.addError || "Add Error"}
                            </Button>
                        </Link>
                    </div>
                </div>

                <ErrorList subjectId={notebook.id} subjectName={notebook.name} />

                <RenameNotebookDialog
                    open={renameDialogOpen}
                    onOpenChange={setRenameDialogOpen}
                    currentName={notebook.name}
                    onRename={handleRename}
                />
            </div>
        </main>
    );
}
