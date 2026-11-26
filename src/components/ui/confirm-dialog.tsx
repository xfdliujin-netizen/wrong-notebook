"use client";

import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface ConfirmOptions {
    title: string;
    description?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: "default" | "destructive";
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const fallbackConfirm: ConfirmFn = async (options) => {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
        return window.confirm(options.description ? `${options.title}\n${options.description}` : options.title);
    }
    return false;
};

const ConfirmContext = createContext<ConfirmFn>(fallbackConfirm);

export function useConfirm(): ConfirmFn {
    return useContext(ConfirmContext);
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState<ConfirmOptions>({ title: "" });
    const resolverRef = useRef<((value: boolean) => void) | null>(null);

    const confirm = useCallback<ConfirmFn>((opts) => {
        setOptions(opts);
        setOpen(true);
        return new Promise<boolean>((resolve) => {
            resolverRef.current = resolve;
        });
    }, []);

    const finish = useCallback((result: boolean) => {
        setOpen(false);
        const resolve = resolverRef.current;
        resolverRef.current = null;
        if (resolve) resolve(result);
    }, []);

    return (
        <ConfirmContext.Provider value={confirm}>
            {children}
            <Dialog open={open} onOpenChange={(next) => { if (!next) finish(false); }}>
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle>{options.title}</DialogTitle>
                        {options.description && (
                            <DialogDescription className="whitespace-pre-wrap pt-1">
                                {options.description}
                            </DialogDescription>
                        )}
                    </DialogHeader>
                    <DialogFooter className="gap-2 sm:gap-2">
                        <Button variant="outline" onClick={() => finish(false)}>
                            {options.cancelLabel || "取消"}
                        </Button>
                        <Button
                            variant={options.variant === "destructive" ? "destructive" : "default"}
                            onClick={() => finish(true)}
                            data-testid="confirm-dialog-accept"
                        >
                            {options.confirmLabel || "确认"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </ConfirmContext.Provider>
    );
}
