"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type UndoItem = {
  id: number;
  message: string;
  onUndo?: () => Promise<void> | void;
  busy?: boolean;
  unauthenticated?: boolean;
};

type NotifyOptions = {
  unauthenticated?: boolean;
};

type UndoContextValue = {
  notify: (message: string, onUndo?: () => Promise<void> | void, options?: NotifyOptions) => void;
  hasToasts: boolean;
};

const UndoContext = createContext<UndoContextValue | null>(null);

export function useUndo() {
  const ctx = useContext(UndoContext);
  if (!ctx) {
    return { notify: () => {}, hasToasts: false };
  }
  return ctx;
}

const UNDO_TIMEOUT_MS = 8000;

export function UndoProvider({ children }: { children: React.ReactNode }) {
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
        { id, message, onUndo, busy: false, unauthenticated: options?.unauthenticated },
      ]);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        undoInFlightRef.current.delete(id);
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, UNDO_TIMEOUT_MS);
      timersRef.current.set(id, timer);
    },
    [],
  );

  // Measure rendered toast stack height so fixed toasts never cover bottom actions (F8).
  useEffect(() => {
    const el = stackRef.current;
    if (!el || items.length === 0) {
      queueMicrotask(() => setSpacerHeight(0));
      return;
    }
    const update = () => setSpacerHeight(el.getBoundingClientRect().height + 16);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [items.length]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  async function handleUndo(item: UndoItem) {
    if (!item.onUndo || item.busy || undoInFlightRef.current.has(item.id)) return;
    undoInFlightRef.current.add(item.id);
    const timer = timersRef.current.get(item.id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(item.id);
    }
    setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, busy: true } : it)));
    try {
      await item.onUndo();
    } finally {
      remove(item.id);
    }
  }

  return (
    <UndoContext.Provider value={{ notify, hasToasts: items.length > 0 }}>
      {children}
      {spacerHeight > 0 && (
        <div
          aria-hidden="true"
          style={{ height: `${spacerHeight}px` }}
          className="shrink-0"
        />
      )}
      <div
        ref={stackRef}
        role="status"
        aria-live="polite"
        className={
          items.length > 0
            ? "fixed right-4 left-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-col gap-2 lg:right-6 lg:bottom-6 lg:left-auto lg:w-[400px]"
            : "sr-only"
        }
      >
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-xl bg-accent px-3.5 py-2.5 text-on-accent"
          >
            <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere text-sm font-medium">
              {item.message}
              {item.unauthenticated && (
                <>
                  {" "}
                  <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
                    Đăng nhập ở tab mới
                  </a>
                </>
              )}
            </span>
            {item.onUndo && (
              <button
                type="button"
                className="min-h-11 shrink-0 cursor-pointer rounded border border-on-accent px-3 py-2 text-sm font-semibold text-on-accent hover:opacity-85 disabled:opacity-60"
                disabled={item.busy}
                onClick={() => handleUndo(item)}
              >
                Hoàn tác
              </button>
            )}
            <button
              type="button"
              aria-label="Đóng thông báo"
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-on-accent hover:opacity-80"
              onClick={() => remove(item.id)}
            >
              <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </UndoContext.Provider>
  );
}
