"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { BackButton } from "@/components/ui/back-button";
import { Plus, BookOpen } from "lucide-react";
import { NotebookCard } from "@/components/notebook-card";
import { CreateNotebookDialog } from "@/components/create-notebook-dialog";
import { RenameNotebookDialog } from "@/components/rename-notebook-dialog";
import { Notebook } from "@/types/api";
import { apiClient } from "@/lib/api-client";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/components/ui/toast-provider";
import { useConfirm } from "@/components/ui/confirm-dialog";

export default function NotebooksPage() {
    const router = useRouter();
    const { t } = useLanguage();
    const toast = useToast();
    const confirmDialog = useConfirm();
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [loading, setLoading] = useState(true);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [renameTarget, setRenameTarget] = useState<Notebook | null>(null);

    useEffect(() => {
        fetchNotebooks();
    }, []);

    const fetchNotebooks = async () => {
        try {
            const data = await apiClient.get<Notebook[]>("/api/notebooks");
            setNotebooks(data);
        } catch (error) {
            console.error("Failed to fetch notebooks:", error);
            toast.error("加载错题本失败");
        } finally {
            setLoading(false);
        }
    };

    const handleCreate = async (name: string) => {
        try {
            await apiClient.post("/api/notebooks", { name });
            await fetchNotebooks();
            toast.success("错题本已创建");
        } catch (error: unknown) {
            console.error(error);
            const apiErr = error as { data?: { message?: string } };
            const message = apiErr.data?.message || t.notebooks?.createError || "Failed to create";
            toast.error(message);
        }
    };

    const handleRename = async (name: string) => {
        if (!renameTarget) return;
        await apiClient.put(`/api/notebooks/${renameTarget.id}`, { name });
        setRenameTarget(null);
        await fetchNotebooks();
        toast.success("重命名成功");
    };

    const handleDelete = async (id: string, errorCount: number, name: string) => {
        if (errorCount > 0) {
            toast.warning(t.notebooks?.deleteNotEmpty || "Please clear all items in this notebook first.");
            return;
        }
        const ok = await confirmDialog({
            title: t.common?.delete || "删除错题本",
            description: (t.notebooks?.deleteConfirm || "Are you sure you want to delete {name}?").replace("{name}", name),
            confirmText: t.common?.delete || "删除",
            cancelText: t.common?.cancel || "取消",
            variant: "destructive",
        });
        if (!ok) return;

        try {
            await apiClient.delete(`/api/notebooks/${id}`);
            await fetchNotebooks();
            toast.success("错题本已删除");
        } catch (error: unknown) {
            console.error(error);
            const apiErr = error as { data?: { message?: string } };
            const message = apiErr.data?.message || t.notebooks?.deleteError || "Failed to delete";
            toast.error(message);
        }
    };

    const handleNotebookClick = (id: string) => {
        router.push(`/notebooks/${id}`);
    };

    return (
        <main className="p-4 md:p-6">
            <div className="max-w-6xl mx-auto space-y-6">
                <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <BackButton fallbackUrl="/" className="shrink-0 mt-0.5" />
                        <div className="min-w-0 space-y-1">
                            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                                {t.notebooks?.title || "My Notebooks"}
                            </h1>
                            <p className="text-muted-foreground text-sm sm:text-base">
                                {t.notebooks?.subtitle || "Manage your mistakes by subject"}
                            </p>
                        </div>
                    </div>
                    <Button onClick={() => setDialogOpen(true)} size="sm" className="shrink-0">
                        <Plus className="mr-1.5 h-4 w-4" />
                        <span className="hidden sm:inline">{t.notebooks?.create || "New Notebook"}</span>
                        <span className="sm:hidden">新建</span>
                    </Button>
                </div>

                {loading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {[1, 2, 3].map((i) => (
                            <div key={i} className="h-32 rounded-xl border bg-card/60 animate-pulse p-5 space-y-4">
                                <div className="flex items-center gap-3">
                                    <div className="h-9 w-9 rounded-xl bg-muted" />
                                    <div className="h-5 w-32 rounded bg-muted" />
                                </div>
                                <div className="h-5 w-20 rounded bg-muted" />
                            </div>
                        ))}
                    </div>
                ) : notebooks.length === 0 ? (
                    <div className="text-center py-14 px-4 border-2 border-dashed rounded-2xl bg-card/40">
                        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                            <BookOpen className="h-6 w-6" />
                        </div>
                        <p className="text-muted-foreground mb-5 text-sm sm:text-base">
                            {t.notebooks?.empty || "No notebooks yet."}
                        </p>
                        <Button onClick={() => setDialogOpen(true)}>
                            <Plus className="mr-2 h-4 w-4" />
                            {t.notebooks?.createFirst || "Create Notebook"}
                        </Button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {notebooks.map((notebook) => (
                            <NotebookCard
                                key={notebook.id}
                                id={notebook.id}
                                name={notebook.name}
                                errorCount={notebook._count?.errorItems || 0}
                                onClick={() => handleNotebookClick(notebook.id)}
                                onRename={() => setRenameTarget(notebook)}
                                onDelete={() => handleDelete(notebook.id, notebook._count?.errorItems || 0, notebook.name)}
                                itemLabel={t.notebooks?.items || "items"}
                            />
                        ))}
                    </div>
                )}

                <CreateNotebookDialog
                    key={t.common.loading}
                    open={dialogOpen}
                    onOpenChange={setDialogOpen}
                    onCreate={handleCreate}
                />

                <RenameNotebookDialog
                    open={!!renameTarget}
                    onOpenChange={(open) => { if (!open) setRenameTarget(null); }}
                    currentName={renameTarget?.name || ""}
                    onRename={handleRename}
                />
            </div>
        </main>
    );
}
