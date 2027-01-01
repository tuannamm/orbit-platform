"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMessages } from "@/lib/i18n/provider";

export function ImageLightbox<T extends { name: string }>({
  src,
  referrerPolicy,
  closeOnBackground,
  images,
  index,
  undoMessage,
  onUndo,
  onDismissUndo,
  onChangeIndex,
  onDelete,
  onClose,
}: {
  src: (image: T) => string;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  closeOnBackground?: boolean;
  images: T[];
  index: number;
  undoMessage?: string | null;
  onUndo?: () => void;
  onDismissUndo?: () => void;
  onChangeIndex?: (next: number) => void;
  onDelete?: (file: T) => void;
  onClose: () => void;
}) {
  const m = useMessages();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [swipeDx, setSwipeDx] = useState(0);
  const [interacting, setInteracting] = useState(false);
  const [prevIndex, setPrevIndex] = useState(index);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);
  const dragRef = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    startPanX: number;
    startPanY: number;
    background: boolean;
    mode: "swipe" | "pan";
  } | null>(null);
  const lastTapRef = useRef<{ at: number; x: number; y: number } | null>(null);

  if (prevIndex !== index) {
    setPrevIndex(index);
    setScale(1);
    setPan({ x: 0, y: 0 });
    setSwipeDx(0);
  }

  const current = images[index] ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const stepZoom = useCallback((delta: number) => {
    setScale((currentScale) => {
      const next = Math.max(1, Math.min(4, Number((currentScale + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (images.length <= 1) return;
    onChangeIndex?.(index > 0 ? index - 1 : images.length - 1);
  }, [images.length, index, onChangeIndex]);

  const goNext = useCallback(() => {
    if (images.length <= 1) return;
    onChangeIndex?.(index < images.length - 1 ? index + 1 : 0);
  }, [images.length, index, onChangeIndex]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      stepZoom(0.5);
    } else if (event.key === "-") {
      event.preventDefault();
      stepZoom(-0.5);
    } else if (event.key === "0") {
      event.preventDefault();
      resetZoom();
    }
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stageRef.current?.setPointerCapture(event.pointerId);
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { startDist: Math.max(dist, 1), startScale: scale };
      dragRef.current = null;
      setInteracting(true);
      setSwipeDx(0);
      return;
    }
    if (pointersRef.current.size === 1) {
      setInteracting(true);
      dragRef.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: performance.now(),
        startPanX: pan.x,
        startPanY: pan.y,
        background: event.target === event.currentTarget,
        mode: scale > 1 ? "pan" : "swipe",
      };
    }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const next = Math.max(1, Math.min(4, pinchRef.current.startScale * (dist / pinchRef.current.startDist)));
      setScale(next);
      if (next === 1) setPan({ x: 0, y: 0 });
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.mode === "pan") {
      setPan({ x: drag.startPanX + dx, y: drag.startPanY + dy });
    } else if (images.length > 1) {
      setSwipeDx(dx);
    }
  }

  function finishPointer(event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) setInteracting(false);
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const moved = Math.hypot(dx, dy);

    if (!cancelled && moved < 10) {
      if (closeOnBackground && drag.background) return onClose();
      const nowAt = event.timeStamp;
      const prev = lastTapRef.current;
      if (prev && nowAt - prev.at < 320 && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) < 30) {
        lastTapRef.current = null;
        if (scale > 1) resetZoom();
        else setScale(2);
      } else {
        lastTapRef.current = { at: nowAt, x: event.clientX, y: event.clientY };
      }
      setSwipeDx(0);
      return;
    }

    if (!cancelled && drag.mode === "swipe" && images.length > 1) {
      const elapsed = Math.max(1, performance.now() - drag.at);
      const velocity = Math.abs(dx) / elapsed;
      if (Math.abs(dx) >= 48 || (Math.abs(dx) > 28 && velocity > 0.35)) {
        if (dx < 0) goNext();
        else goPrev();
      }
    }
    setSwipeDx(0);
  }

  if (!current) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={m.files.viewImage}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black/95 p-0 text-white backdrop:bg-black/80"
    >
      <div className="flex h-full w-full flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between gap-1 border-b border-white/15 px-2 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {images.length > 1 && <span className="shrink-0 text-xs font-semibold tabular-nums text-white/90">
              {m.files.imageCounter(index + 1, images.length)}
            </span>}
            <span className="min-w-0 truncate text-xs text-white/75">{current.name}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-40"
              aria-label={m.files.zoomOut}
              disabled={scale <= 1}
              onClick={() => stepZoom(-0.5)}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M5 12h14" />
              </svg>
            </button>
            <button
              type="button"
              className="flex h-11 min-w-11 items-center justify-center rounded-lg px-1 text-xs font-semibold tabular-nums text-white hover:bg-white/15"
              aria-label={m.files.resetZoom}
              onClick={resetZoom}
            >
              {Math.round(scale * 100)}%
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-40"
              aria-label={m.files.zoomIn}
              disabled={scale >= 4}
              onClick={() => stepZoom(0.5)}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            {onDelete && <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-red-300 hover:bg-white/15"
              aria-label={m.files.deleteFile(current.name)}
              onClick={() => onDelete(current)}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15" />
              </svg>
            </button>}
            <button
              type="button"
              className="flex size-11 items-center justify-center rounded-lg text-white hover:bg-white/15"
              aria-label={m.files.closeViewer}
              onClick={onClose}
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          data-lightbox-stage=""
          className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => finishPointer(event, false)}
          onPointerCancel={(event) => finishPointer(event, true)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            referrerPolicy={referrerPolicy}
            src={src(current)}
            alt={current.name}
            draggable={false}
            className="max-h-full max-w-full object-contain transition-transform duration-100 motion-reduce:transition-none"
            style={{
              cursor: scale > 1 ? "grab" : "zoom-in",
              transform: `translate3d(${pan.x + swipeDx}px, ${pan.y}px, 0) scale(${scale})`,
              transitionDuration: interacting ? "0ms" : undefined,
            }}
          />

          {images.length > 1 && (
            <>
              <button
                type="button"
                className="absolute left-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
                aria-label={m.files.previousImage}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={goPrev}
              >
                <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <button
                type="button"
                className="absolute right-2 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
                aria-label={m.files.nextImage}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={goNext}
              >
                <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </>
          )}
        </div>

        {undoMessage && (
          <div className="flex items-center justify-between gap-2 border-t border-white/15 bg-black/90 px-3 py-2">
            <span className="text-sm text-white">{undoMessage}</span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="min-h-11 rounded-lg border border-white/40 px-3 text-sm font-semibold text-white hover:bg-white/15"
                onClick={onUndo}
              >
                {m.undoToast.undo}
              </button>
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-lg text-white/75 hover:bg-white/15"
                aria-label={m.undoToast.dismiss}
                onClick={onDismissUndo}
              >
                <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
