"use client";

import { useCallback, useState, useEffect, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { UploadCloud, Loader2, Monitor, ClipboardPaste } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/components/ui/toast-provider";

declare global {
    interface Window {
        CaptureController: {
            new(): {
                setFocusBehavior(behavior: 'no-focus-change' | 'focus-capturing-application'): void;
            };
        };
    }
}

interface UploadZoneProps {
    onImageSelect: (file: File) => void;
    isAnalyzing: boolean;
}

export function UploadZone({ onImageSelect, isAnalyzing }: UploadZoneProps) {
    const { t } = useLanguage();
    const toast = useToast();
    const [isScreenshotting, setIsScreenshotting] = useState(false);
    const [isClient, setIsClient] = useState(false);

    useEffect(() => {
        setIsClient(true);
    }, []);

    // 支持 Ctrl+V / Cmd+V 直接粘贴剪贴板图片
    useEffect(() => {
        if (isAnalyzing) return;
        const handlePaste = (e: ClipboardEvent) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (const item of Array.from(items)) {
                if (item.type.startsWith("image/")) {
                    const file = item.getAsFile();
                    if (file) {
                        e.preventDefault();
                        onImageSelect(file);
                        toast.info("已读取剪贴板图片，请框选题目区域");
                        break;
                    }
                }
            }
        };
        window.addEventListener("paste", handlePaste);
        return () => window.removeEventListener("paste", handlePaste);
    }, [isAnalyzing, onImageSelect, toast]);

    const onDrop = useCallback(
        (acceptedFiles: File[]) => {
            const file = acceptedFiles[0];
            if (file) {
                onImageSelect(file);
            }
        },
        [onImageSelect]
    );

    const { getRootProps, isDragActive } = useDropzone({
        onDrop,
        accept: {
            "image/*": [".jpeg", ".jpg", ".png"],
        },
        maxFiles: 1,
        disabled: isAnalyzing,
    });

    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) onImageSelect(file);
        e.target.value = "";
    };

    const [isTouchDevice, setIsTouchDevice] = useState(false);
    useEffect(() => {
        if (typeof window === "undefined") return;
        setIsTouchDevice(
            "ontouchstart" in window ||
            (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0)
        );
    }, []);

    const isScreenshotSupported = () => {
        return isClient &&
            typeof navigator !== 'undefined' &&
            'mediaDevices' in navigator &&
            'getDisplayMedia' in navigator.mediaDevices;
    };

    const handleScreenshot = async () => {
        if (!isScreenshotSupported()) {
            toast.warning(t.upload.screenshotNotSupported);
            return;
        }

        setIsScreenshotting(true);
        try {
            let controller;
            if ('CaptureController' in window) {
                controller = new window.CaptureController();
            }

            const displayMediaOptions: DisplayMediaStreamOptions & {
                preferCurrentTab?: boolean;
                controller?: unknown;
            } = {
                video: true,
                audio: false,
                preferCurrentTab: false,
            };

            if (controller) {
                displayMediaOptions.controller = controller;
            }

            const stream = await navigator.mediaDevices.getDisplayMedia(displayMediaOptions);
            const [videoTrack] = stream.getVideoTracks();
            const settings = videoTrack.getSettings() as MediaTrackSettings & { displaySurface?: string };

            if (controller && (settings.displaySurface === 'browser' || settings.displaySurface === 'window')) {
                try {
                    controller.setFocusBehavior('no-focus-change');
                } catch {
                    // ignore unsupported focus behavior
                }
            }

            const video = document.createElement('video');
            video.srcObject = stream;
            video.muted = true;
            video.autoplay = true;
            video.playsInline = true;

            await new Promise<void>((resolve, reject) => {
                video.onloadedmetadata = () => {
                    video.play().then(() => resolve()).catch(reject);
                };
                video.onerror = reject;
            });

            await new Promise((resolve) => setTimeout(resolve, 400));

            if (video.videoWidth === 0 || video.videoHeight === 0) {
                throw new Error('视频没有有效尺寸');
            }

            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('无法获取 canvas 上下文');

            ctx.drawImage(video, 0, 0);
            stream.getTracks().forEach((track) => track.stop());

            canvas.toBlob((blob) => {
                if (blob) {
                    const file = new File([blob], `screenshot-${Date.now()}.png`, { type: 'image/png' });
                    onImageSelect(file);
                } else {
                    toast.error('截图转换失败');
                }
            }, 'image/png', 1.0);
        } catch (error) {
            console.error('Screenshot failed:', error);
            if (error instanceof Error) {
                if (error.name === 'NotAllowedError') {
                    toast.warning(t.upload.screenshotPermissionDenied);
                } else {
                    toast.error(`${t.upload.screenshotFailed}: ${error.message}`);
                }
            }
        } finally {
            setIsScreenshotting(false);
        }
    };

    return (
        <div className="space-y-4">
            <div {...getRootProps({ noClick: true })}>
                <label
                    htmlFor="upload-zone-file"
                    className={`block w-full ${isAnalyzing ? "cursor-not-allowed" : "cursor-pointer"}`}
                >
                    <Card
                        className={`relative overflow-hidden border-2 border-dashed transition-all hover:border-primary/60 hover:bg-primary/[0.02] ${
                            isDragActive
                                ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                                : "border-muted-foreground/25"
                        }`}
                    >
                        <input
                            id="upload-zone-file"
                            ref={fileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/*"
                            className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                            disabled={isAnalyzing}
                            onChange={handleFileChange}
                        />
                        <CardContent className="pointer-events-none flex min-h-[240px] flex-col items-center justify-center space-y-4 py-10 text-center">
                            <div className="rounded-2xl bg-primary/10 p-4 text-primary">
                                {isAnalyzing ? (
                                    <Loader2 className="h-9 w-9 animate-spin" />
                                ) : (
                                    <UploadCloud className="h-9 w-9" />
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <h3 className="text-base sm:text-lg font-semibold">
                                    {isAnalyzing ? t.app.analyzing : t.upload.analyze}
                                </h3>
                                <p className="text-sm text-muted-foreground">
                                    {isAnalyzing ? t.app.analyzing : t.app.dragDrop}
                                </p>
                                {isTouchDevice && (t.upload as Record<string, string>).tapToSelect && (
                                    <p className="text-sm font-medium text-primary">
                                        {(t.upload as Record<string, string>).tapToSelect}
                                    </p>
                                )}
                                <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-xs text-muted-foreground">
                                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1">
                                        <ClipboardPaste className="h-3.5 w-3.5" />
                                        支持 Ctrl+V 粘贴截图
                                    </span>
                                    <span className="rounded-full bg-muted px-2.5 py-1">
                                        {t.upload.support}
                                    </span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </label>
            </div>

            {isScreenshotSupported() && (
                <div className="flex flex-wrap items-center justify-center gap-3">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleScreenshot}
                        disabled={isAnalyzing || isScreenshotting}
                    >
                        {isScreenshotting ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            <Monitor className="h-4 w-4" />
                        )}
                        {isScreenshotting ? t.common.pleaseWait : t.upload.screenshot}
                    </Button>
                    <span className="text-xs text-muted-foreground">
                        {t.upload.screenshotDesc}
                    </span>
                </div>
            )}
        </div>
    );
}
