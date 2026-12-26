"use client";

import { useLocale, useMessages } from "@/lib/i18n/provider";
import { isErrorKey } from "@/lib/i18n/errors";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type ToastAction = {
  label: string;
  onAction: () => Promise<void> | void;
};

type UndoItem = {
  id: number;
  message: string;
  onUndo?: () => Promise<void> | void;
  actionLabel?: string;
  secondaryAction?: ToastAction;
  busy?: boolean;
  unauthenticated?: boolean;
  warning?: boolean;
};

type NotifyOptions = {
  actionLabel?: string;
  secondaryAction?: ToastAction;
  unauthenticated?: boolean;
  warning?: boolean;
};

type UndoContextValue = {
  notify: (message: string, onUndo?: () => Promise<void> | void, options?: NotifyOptions) => number;
  dismiss: (id: number) => void;
  hasToasts: boolean;
};

const UndoContext = createContext<UndoContextValue | null>(null);

export function useUndo() {
  const ctx = useContext(UndoContext);
  if (!ctx) {
    return { notify: () => 0, dismiss: () => {}, hasToasts: false };
  }
  return ctx;
}

const UNDO_TIMEOUT_MS = 8000;

export function UndoProvider({ children }: { children: React.ReactNode }) {
  const m = useMessages();
  const locale = useLocale();
  const prevLocaleRef = useRef(locale);
  const [items, setItems] = useState<UndoItem[]>([]);
  const [spacerHeight, setSpacerHeight] = useState(0);
  const timersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const undoInFlightRef = useRef<Set<number>>(new Set());
  const stackRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);

  const remove = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    undoInFlightRef.current.delete(id);
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, onUndo?: () => Promise<void> | void, options?: NotifyOptions) => {
      const id = ++seqRef.current;
      setItems((prev) => [
        ...prev.slice(-2),
        {
          id,
          message,
          onUndo,
          actionLabel: options?.actionLabel,
          secondaryAction: options?.secondaryAction,
          busy: false,
          unauthenticated: options?.unauthenticated,
          warning: options?.warning,
        },
      ]);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        undoInFlightRef.current.delete(id);
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, onUndo || options?.secondaryAction || options?.unauthenticated || options?.warning ? UNDO_TIMEOUT_MS : 3000);
      timersRef.current.set(id, timer);
      return id;
    },
    [],
  );

  useEffect(() => {
    document.documentElement.style.setProperty("--toast-space", `${spacerHeight}px`);
    return () => { document.documentElement.style.removeProperty("--toast-space"); };
  }, [spacerHeight]);

  // Measure rendered toast stack height so fixed toasts never cover bottom actions (F8).
  useEffect(() => {
    const el = stackRef.current;
    if (!el || items.length === 0) {
      queueMicrotask(() => setSpacerHeight(0));
      return;
    }
    const update = () => setSpacerHeight(
      Array.from(el.children).reduce((height, child) => height + child.getBoundingClientRect().height, 0) +
        Math.max(0, el.children.length - 1) * 8 + 16,
    );
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [items.length]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    // Close non-undo toasts on language switch so stale-language text disappears; undoable toasts stay.
    queueMicrotask(() => {
      setItems((prev) => {
        const next = prev.filter((item) => {
          if (item.onUndo || item.secondaryAction) return true;
          const timer = timersRef.current.get(item.id);
          if (timer) {
            clearTimeout(timer);
            timersRef.current.delete(item.id);
          }
          return false;
        });
        return next.length === prev.length ? prev : next;
      });
    });
  }, [locale]);

  async function handleAction(item: UndoItem, action?: () => Promise<void> | void) {
    if (!action || item.busy || undoInFlightRef.current.has(item.id)) return;
    undoInFlightRef.current.add(item.id);
    const timer = timersRef.current.get(item.id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(item.id);
    }
    setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, busy: true } : it)));
    try {
      await action();
    } finally {
      remove(item.id);
    }
  }

  return (
    <UndoContext.Provider value={{ notify, dismiss: remove, hasToasts: items.length > 0 }}>
      {children}
      {spacerHeight > 0 && (
        <div
          aria-hidden="true"
          data-toast-spacer=""
          style={{ height: `${spacerHeight}px` }}
          className="shrink-0"
        />
      )}
      <div
        ref={stackRef}
        role="status"
        data-keep-editors=""
        aria-live="polite"
        className={
          items.length > 0
            ? "pointer-events-none fixed top-0 right-4 left-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-col-reverse gap-2 lg:right-6 lg:bottom-6 lg:left-auto lg:w-[400px]"
            : "sr-only"
        }
      >
        {items.map((item) => {
          const message = (
            <span className="min-w-0 flex-1 wrap-anywhere text-sm font-medium">
              {isErrorKey(item.message) ? m.errors[item.message] : item.message}
              {item.unauthenticated && (
                <>
                  {" "}
                  <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
                    {m.undoToast.signInNewTab}
                  </a>
                </>
              )}
            </span>
          );
          const dismissButton = (className: string) => (
            <button
              type="button"
              aria-label={m.undoToast.dismiss}
              className={className}
              onClick={() => remove(item.id)}
            >
              <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          );
          const surface = item.warning
            ? "border-warn-line bg-warn-bg text-warn-ink"
            : "border-line bg-surface text-ink";

          if (item.secondaryAction) {
            return (
              <div
                key={item.id}
                className={`pointer-events-auto flex flex-col gap-1.5 rounded-xl border px-3.5 py-2 shadow-lg ${surface}`}
              >
                <div className="flex items-center justify-between gap-2">
                  {message}
                  {dismissButton("-my-1.5 -mr-1.5 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:text-ink")}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {item.onUndo && (
                    <button
                      type="button"
                      className="min-h-11 shrink-0 cursor-pointer rounded border border-accent px-3 py-2 text-sm font-semibold text-accent hover:opacity-85 disabled:opacity-60"
                      disabled={item.busy}
                      onClick={() => handleAction(item, item.onUndo)}
                    >
                      {item.actionLabel ?? m.undoToast.undo}
                    </button>
                  )}
                  <button
                    type="button"
                    className="min-h-11 shrink-0 cursor-pointer rounded border border-line px-3 py-2 text-sm font-semibold text-ink hover:bg-surface-2 disabled:opacity-60"
                    disabled={item.busy}
                    onClick={() => handleAction(item, item.secondaryAction?.onAction)}
                  >
                    {item.secondaryAction.label}
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={item.id}
              className={`pointer-events-auto flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 shadow-lg ${surface}`}
            >
              {message}
              {item.onUndo && (
                <button
                  type="button"
                  className="min-h-11 shrink-0 cursor-pointer rounded border border-accent px-3 py-2 text-sm font-semibold text-accent hover:opacity-85 disabled:opacity-60"
                  disabled={item.busy}
                  onClick={() => handleAction(item, item.onUndo)}
                >
                  {item.actionLabel ?? m.undoToast.undo}
                </button>
              )}
              {dismissButton("flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:text-ink")}
            </div>
          );
        })}
      </div>
    </UndoContext.Provider>
  );
}
