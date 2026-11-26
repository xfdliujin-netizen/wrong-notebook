"use client";

import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from "lucide-react";

type ToastType = "success" | "error" | "info" | "warning";

interface ToastItem {
    id: string;
    type: ToastType;
    message: string;
    description?: string;
}

interface ToastApi {
    success: (message: string, description?: string) => void;
    error: (message: string, description?: string) => void;
    info: (message: string, description?: string) => void;
    warning: (message: string, description?: string) => void;
}

const noopToast: ToastApi = {
    success: () => {},
    error: () => {},
    info: () => {},
    warning: () => {},
};

const ToastContext = createContext<ToastApi>(noopToast);

export function useToast(): ToastApi {
    return useContext(ToastContext);
}

const STYLES: Record<ToastType, { border: string; icon: React.ReactNode }> = {
    success: {
        border: "border-emerald-200 bg-emerald-50/95 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/95 dark:text-emerald-100",
        icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />,
    },
    error: {
        border: "border-rose-200 bg-rose-50/95 text-rose-950 dark:border-rose-900 dark:bg-rose-950/95 dark:text-rose-100",
        icon: <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />,
    },
    warning: {
        border: "border-amber-200 bg-amber-50/95 text-amber-950 dark:border-amber-900 dark:bg-amber-950/95 dark:text-amber-100",
        icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
    },
    info: {
        border: "border-border bg-card/95 text-foreground",
        icon: <Info className="h-4 w-4 shrink-0 text-primary" />,
    },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
    const [toasts, setToasts] = useState<ToastItem[]>([]);

    const dismiss = useCallback((id: string) => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
    }, []);

    const push = useCallback((type: ToastType, message: string, description?: string) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        setToasts((prev) => [...prev.slice(-4), { id, type, message, description }]);
        const duration = type === "error" ? 5000 : 3500;
        window.setTimeout(() => dismiss(id), duration);
    }, [dismiss]);

    const api = useMemo<ToastApi>(() => ({
        success: (m, d) => push("success", m, d),
        error: (m, d) => push("error", m, d),
        info: (m, d) => push("info", m, d),
        warning: (m, d) => push("warning", m, d),
    }), [push]);

    return (
        <ToastContext.Provider value={api}>
            {children}
            {toasts.length > 0 && (
                <div
                    className="print:hidden fixed top-4 left-1/2 -translate-x-1/2 sm:top-auto sm:left-auto sm:translate-x-0 sm:bottom-6 sm:right-6 z-[100] flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
                    aria-live="polite"
                >
                    {toasts.map((item) => (
                        <div
                            key={item.id}
                            role="status"
                            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-4 py-3 shadow-lg backdrop-blur-md transition-all animate-in fade-in slide-in-from-bottom-2 duration-200 ${STYLES[item.type].border}`}
                        >
                            <span className="mt-0.5">{STYLES[item.type].icon}</span>
                            <div className="flex-1 min-w-0 text-sm">
                                <p className="font-medium leading-snug break-words">{item.message}</p>
                                {item.description && (
                                    <p className="mt-0.5 text-xs opacity-80 break-words">{item.description}</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => dismiss(item.id)}
                                className="rounded-md p-1 opacity-60 hover:opacity-100 transition-opacity"
                                aria-label="Close"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </ToastContext.Provider>
    );
}
