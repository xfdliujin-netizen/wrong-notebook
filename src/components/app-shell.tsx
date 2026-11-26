"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
    BookOpen,
    FileText,
    Tags,
    BarChart3,
    Gift,
    LogOut,
    Sparkles,
    Home,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsDialog } from "@/components/settings-dialog";
import { BroadcastNotification } from "@/components/broadcast-notification";
import { useLanguage } from "@/contexts/LanguageContext";

const CHROMELESS_PREFIXES = ["/login", "/register", "/print-preview"];

function isChromelessPath(pathname: string | null): boolean {
    if (!pathname) return false;
    if (CHROMELESS_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
    if (/^\/papers\/[^/]+\/print/.test(pathname)) return true;
    return false;
}

export function AppShell({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    const { t } = useLanguage();

    if (isChromelessPath(pathname)) {
        return <>{children}</>;
    }

    const navItems = [
        { href: "/", label: t.nav?.home || "工作台", icon: Home, match: (p: string) => p === "/" },
        {
            href: "/notebooks",
            label: t.nav?.notebooks || t.app.viewNotebook || "错题本",
            icon: BookOpen,
            match: (p: string) => p.startsWith("/notebooks") || p.startsWith("/error-items"),
        },
        {
            href: "/papers",
            label: t.nav?.papers || "AI 组卷",
            icon: FileText,
            match: (p: string) => p.startsWith("/papers") || p.startsWith("/practice"),
        },
        { href: "/tags", label: t.nav?.tags || t.app?.tags || "知识点", icon: Tags, match: (p: string) => p.startsWith("/tags") },
        { href: "/stats", label: t.nav?.stats || t.app?.stats || "学情", icon: BarChart3, match: (p: string) => p.startsWith("/stats") },
        { href: "/lottery", label: t.nav?.lottery || t.lottery?.title || "抽奖", icon: Gift, match: (p: string) => p.startsWith("/lottery") },
    ];

    const mobileItems = navItems.slice(0, 5);

    return (
        <div className="min-h-screen flex flex-col bg-background">
            {/* Unified Top Navigation Bar */}
            <header className="print:hidden sticky top-0 z-40 border-b bg-card/85 backdrop-blur-md">
                <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
                    {/* Brand */}
                    <Link href="/" className="flex items-center gap-2 shrink-0 group">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs group-hover:bg-primary/90 transition-colors">
                            <Sparkles className="h-4 w-4" />
                        </div>
                        <span className="font-semibold tracking-tight text-sm sm:text-base">
                            {t.app?.title || "AI 智能错题本"}
                        </span>
                    </Link>

                    {/* Desktop Primary Nav */}
                    <nav className="hidden lg:flex items-center gap-1" aria-label="Main navigation">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const active = pathname ? item.match(pathname) : false;
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                                        active
                                            ? "bg-primary/10 text-primary"
                                            : "text-muted-foreground hover:bg-accent hover:text-foreground"
                                    }`}
                                >
                                    <Icon className="h-4 w-4" />
                                    <span>{item.label}</span>
                                </Link>
                            );
                        })}
                    </nav>

                    {/* Right Utility Cluster (single Settings & single Logout for E2E & clean UX) */}
                    <div className="flex items-center gap-1 shrink-0">
                        <BroadcastNotification />
                        <SettingsDialog />
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            className="rounded-full text-muted-foreground hover:text-destructive"
                            onClick={() => signOut({ callbackUrl: "/login" })}
                            title={t.app?.logout || "Logout"}
                        >
                            <LogOut className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <div className="flex-1 pb-20 lg:pb-8">
                {children}
            </div>

            {/* Mobile / Tablet Bottom Navigation Bar */}
            <nav
                className="print:hidden lg:hidden fixed bottom-0 inset-x-0 z-40 border-t bg-card/95 backdrop-blur-md"
                aria-label="Mobile navigation"
            >
                <div className="mx-auto grid max-w-lg grid-cols-5 h-16 px-1">
                    {mobileItems.map((item) => {
                        const Icon = item.icon;
                        const active = pathname ? item.match(pathname) : false;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                                    active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                <Icon className={`h-5 w-5 ${active ? "text-primary" : ""}`} />
                                <span className="truncate max-w-full px-0.5">{item.label}</span>
                            </Link>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
}
