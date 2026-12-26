"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  addChecklistItems,
  applySeriesChanges,
  deleteChecklistItem,
  moveChecklistItem,
  renameChecklistItem,
  restoreChecklistItem,
  toggleChecklistItem,
  type SeriesApply,
} from "@/app/actions";
import type { ChecklistItem } from "@/lib/checklist";
import { prepareChecklistSubmission } from "@/lib/checklist-draft";
import { ActionAlert, type InlineError } from "./action-alert";
import { useUndo } from "./undo-toast";
import { useMessages } from "@/lib/i18n/provider";
import { isTitleDoubleTap, type TitleTap } from "@/lib/item-title";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { raceWithTimeout } from "./review-contract";

const checklistClosers = new Map<string, () => Promise<boolean>>();

export function flushChecklist(taskId: string): Promise<boolean> {
  return checklistClosers.get(taskId)?.() ?? Promise.resolve(true);
}

const CHECKLIST_LIMIT = 50;
const CHECKLIST_TEXT_MAX = 200;
const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_MAX_STEP = 12;

function splitLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const style = getComputedStyle(node);
    if ((style.overflowY === "auto" || style.overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function getScrollTop(container: HTMLElement | null): number {
  return container ? container.scrollTop : window.scrollY;
}

function scrollByDelta(container: HTMLElement | null, delta: number) {
  if (container) container.scrollTop += delta;
  else window.scrollBy(0, delta);
}

function ListIcon({ className = "size-3.5 shrink-0" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6h11M9 12h11M9 18h11" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  );
}

function GripIcon() {
  return (
    <svg className="size-5 pointer-events-none" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <circle cx="7" cy="5" r="1.5" />
      <circle cx="13" cy="5" r="1.5" />
      <circle cx="7" cy="10" r="1.5" />
      <circle cx="13" cy="10" r="1.5" />
      <circle cx="7" cy="15" r="1.5" />
      <circle cx="13" cy="15" r="1.5" />
    </svg>
  );
}

export function ChecklistMark({ items }: { items: readonly ChecklistItem[] | null | undefined }) {
  const m = useMessages();
  if (!Array.isArray(items) || items.length === 0) return null;
  let done = 0;
  for (const item of items) {
    if (item.done) done += 1;
  }
  return (
    <span className="inline-flex items-center gap-1 tabular-nums">
      <ListIcon />
      <span className="sr-only">{m.checklist.progressLabel(done, items.length)}</span>
      <span aria-hidden="true">{done}/{items.length}</span>
    </span>
  );
}

function offerSeriesApply(
  notify: ReturnType<typeof useUndo>["notify"],
  m: ReturnType<typeof useMessages>,
  message: string,
  seriesApply?: SeriesApply,
) {
  if (!seriesApply) return;
  notify(
    message,
    async () => {
      const applied = await callTaskAction(() => applySeriesChanges(seriesApply), ACTION_ERROR.update);
      if (!applied.ok) {
        notify(applied.error, undefined, { unauthenticated: applied.code === "unauthenticated" });
        return;
      }
      notify(m.series.appliedToLater);
    },
    { actionLabel: m.series.applyToLater },
  );
}

type DragVisual = {
  itemId: string;
  fromIndex: number;
  overIndex: number;
  deltaY: number;
  shiftPx: number;
};

type ActiveDrag = {
  pointerId: number;
  itemId: string;
  fromIndex: number;
  overIndex: number;
  startY: number;
  lastClientY: number;
  startScrollTop: number;
  scrollContainer: HTMLElement | null;
  dragHeight: number;
  startMid: number;
  baseMids: number[];
  rafId: number | null;
};

function ChecklistRow({
  item,
  index,
  total,
  rowRef,
  gripRef,
  dragVisual,
  onStartDrag,
  onToggle,
  onRename,
  onMoveTo,
  onDelete,
}: {
  item: ChecklistItem;
  index: number;
  total: number;
  rowRef: (el: HTMLDivElement | null) => void;
  gripRef: (el: HTMLButtonElement | null) => void;
  dragVisual: DragVisual | null;
  onStartDrag: (event: React.PointerEvent<HTMLButtonElement>, item: ChecklistItem, index: number) => void;
  onToggle: (done: boolean) => void;
  onRename: (text: string) => Promise<boolean>;
  onMoveTo: (toIndex: number, announce: boolean) => void;
  onDelete: () => void;
}) {
  const m = useMessages();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const previousTap = useRef<TitleTap | null>(null);
  const openedByTap = useRef(false);
  const dirty = renaming && draft.trim() !== item.text;

  useEffect(() => {
    if (!renaming) return;
    window.getSelection()?.removeAllRanges();
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [renaming]);

  function startRename(byTap = false) {
    setDraft(item.text);
    openedByTap.current = byTap;
    setRenaming(true);
  }

  async function commitRename() {
    if (saving) return;
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(item.text);
      setRenaming(false);
      return;
    }
    if (trimmed === item.text) {
      setRenaming(false);
      return;
    }
    setSaving(true);
    const ok = await onRename(trimmed);
    setSaving(false);
    if (ok) {
      setRenaming(false);
    } else {
      inputRef.current?.focus({ preventScroll: true });
    }
  }

  const isDragging = dragVisual?.itemId === item.id;
  let shiftY = 0;
  if (dragVisual && !isDragging) {
    const { fromIndex, overIndex, shiftPx } = dragVisual;
    if (fromIndex < overIndex && index > fromIndex && index <= overIndex) {
      shiftY = -shiftPx;
    } else if (fromIndex > overIndex && index >= overIndex && index < fromIndex) {
      shiftY = shiftPx;
    }
  }

  const rowStyle: React.CSSProperties | undefined = isDragging
    ? { transform: `translate3d(0, ${dragVisual.deltaY}px, 0)`, zIndex: 10 }
    : dragVisual
      ? { transform: `translate3d(0, ${shiftY}px, 0)` }
      : undefined;

  return (
    <div
      ref={rowRef}
      data-checklist-item={item.id}
      data-dragging={isDragging ? "" : undefined}
      style={rowStyle}
      className={`relative flex min-h-11 items-center border-b border-line/70 last:border-b-0 ${
        isDragging
          ? "rounded-lg bg-surface shadow-md ring-1 ring-accent/40"
          : dragVisual
            ? "transition-transform duration-150 motion-reduce:transition-none"
            : ""
      }`}
    >
      <button
        ref={gripRef}
        type="button"
        data-checklist-grip=""
        aria-label={m.checklist.dragLabel(item.text)}
        disabled={total <= 1}
        onPointerDown={(event) => {
          event.stopPropagation();
          onStartDrag(event, item, index);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" && index > 0) {
            event.preventDefault();
            event.stopPropagation();
            onMoveTo(index - 1, true);
          } else if (event.key === "ArrowDown" && index < total - 1) {
            event.preventDefault();
            event.stopPropagation();
            onMoveTo(index + 1, true);
          }
        }}
        className="flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink active:cursor-grabbing disabled:cursor-default disabled:opacity-35"
      >
        <GripIcon />
      </button>

      <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
        <input
          type="checkbox"
          className="size-[18px] accent-accent"
          aria-label={m.checklist.doneLabel(item.text)}
          checked={item.done}
          onChange={() => onToggle(!item.done)}
        />
      </label>

      <div className="min-w-0 flex-1">
        {renaming ? (
          <textarea
            ref={inputRef}
            data-checklist-rename=""
            data-unsaved={dirty ? "" : undefined}
            aria-label={m.checklist.itemText}
            rows={1}
            maxLength={CHECKLIST_TEXT_MAX}
            value={draft}
            disabled={saving}
            onChange={(event) => {
              openedByTap.current = false;
              setDraft(event.target.value);
            }}
            onPointerDown={() => { openedByTap.current = false; }}
            onSelect={(event) => {
              const el = event.currentTarget;
              if (!openedByTap.current || el.value.length === 0) return;
              if (el.selectionStart === 0 && el.selectionEnd === el.value.length) {
                openedByTap.current = false;
                el.setSelectionRange(el.value.length, el.value.length);
              }
            }}
            onBlur={() => {
              openedByTap.current = false;
              void commitRename();
            }}
            onKeyDown={(event) => {
              openedByTap.current = false;
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setDraft(item.text);
                setRenaming(false);
              } else if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                void commitRename();
              }
            }}
            className="min-h-11 w-full min-w-0 touch-manipulation resize-none rounded border border-line bg-surface px-2 py-2.5 text-sm leading-snug text-ink [field-sizing:content]"
          />
        ) : (
          <button
            type="button"
            className="flex min-h-11 w-full min-w-0 cursor-pointer touch-manipulation select-none items-center py-2 text-left text-sm leading-snug"
            aria-label={m.checklist.renameLabel(item.text)}
            onMouseDown={(event) => { if (event.detail >= 2) event.preventDefault(); }}
            onDoubleClick={(event) => event.preventDefault()}
            onClick={(event) => {
              if (event.detail === 0) {
                startRename(false);
                return;
              }
              const tap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
              const doubleTap =
                (event.detail >= 2 && (event.nativeEvent as PointerEvent).pointerType !== "touch") ||
                (event.detail > 0 && isTitleDoubleTap(previousTap.current, tap));
              previousTap.current = event.detail > 0 ? tap : null;
              if (doubleTap) {
                previousTap.current = null;
                startRename(true);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === "F2") {
                event.preventDefault();
                event.stopPropagation();
                startRename(false);
              }
            }}
          >
            <span className={`block min-w-0 wrap-anywhere ${item.done ? "text-muted line-through" : "text-ink"}`}>
              {item.text}
            </span>
          </button>
        )}
      </div>

      <button
        type="button"
        data-checklist-delete=""
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger"
        aria-label={m.checklist.deleteLabel(item.text)}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onDelete();
        }}
      >
        <svg className="size-4 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

export function ChecklistEditor({
  taskId,
  initialItems,
}: {
  taskId: string;
  initialItems: readonly ChecklistItem[] | null | undefined;
}) {
  const m = useMessages();
  const { notify } = useUndo();
  const [items, setItems] = useState<ChecklistItem[]>(() => (Array.isArray(initialItems) ? initialItems : []));
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<InlineError | null>(null);
  const [adding, setAdding] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const editorRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const gripRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const focusGripIdRef = useRef<string | null>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const itemsRef = useRef(items);
  const pendingDraftIds = useRef<Map<string, string>>(new Map());
  const restoreFocus = useRef(false);
  const submittingRef = useRef(false);
  const submission = useRef<Promise<boolean> | null>(null);
  const flushRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));
  const pointerDownRef = useRef(false);
  const deferredBlurRef = useRef(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRef = useRef(draft);
  const addingRef = useRef(adding);

  useEffect(() => {
    flushRef.current = () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
      deferredBlurRef.current = false;
      if (submission.current) return submission.current;
      const text = draftRef.current;
      return submitLines(splitLines(text), text, false, true);
    };
  });
  useEffect(() => {
    const flush = () => flushRef.current();
    checklistClosers.set(taskId, flush);
    return () => { if (checklistClosers.get(taskId) === flush) checklistClosers.delete(taskId); };
  }, [taskId]);
  useEffect(() => { itemsRef.current = items; }, [items]);
  useEffect(() => { draftRef.current = draft; }, [draft]);
  useEffect(() => { addingRef.current = adding; }, [adding]);

  // Sync from server props when the task refreshes and no write/drag is currently in flight.
  const [prevInitial, setPrevInitial] = useState(initialItems);
  if (prevInitial !== initialItems) {
    setPrevInitial(initialItems);
    if (!adding && !dragVisual && Array.isArray(initialItems)) {
      setItems(initialItems);
    }
  }

  useEffect(() => {
    if (addOpen) {
      addRef.current?.focus({ preventScroll: true });
    }
  }, [addOpen]);

  useEffect(() => {
    if (!adding && restoreFocus.current) {
      restoreFocus.current = false;
      addRef.current?.focus({ preventScroll: true });
    }
  }, [adding]);

  useEffect(() => {
    const id = focusGripIdRef.current;
    if (!id) return;
    focusGripIdRef.current = null;
    gripRefs.current.get(id)?.focus({ preventScroll: true });
  }, [items]);

  const doneCount = items.reduce((acc, item) => acc + (item.done ? 1 : 0), 0);
  const hasItems = items.length > 0;
  const isEmpty = !hasItems && !addOpen && !error;

  const flushBlurRef = useRef<() => void>(() => {});
  useEffect(() => {
    flushBlurRef.current = () => {
      if (!deferredBlurRef.current) return;
      deferredBlurRef.current = false;
      if (submittingRef.current || addingRef.current) return;
      if (document.activeElement === addRef.current) return;
      const lines = splitLines(draftRef.current);
      if (lines.length === 0) {
        setAddOpen(false);
        return;
      }
      void submitLines(lines, draftRef.current, false, true);
    };
  });

  useEffect(() => {
    if (!addOpen) return;
    function scheduleFlush() {
      if (!deferredBlurRef.current) return;
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
      blurTimerRef.current = setTimeout(() => {
        blurTimerRef.current = null;
        flushBlurRef.current();
      }, 0);
    }
    function onPointerDown() {
      pointerDownRef.current = true;
    }
    function onPointerEnd() {
      pointerDownRef.current = false;
      scheduleFlush();
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerEnd, true);
    document.addEventListener("pointercancel", onPointerEnd, true);
    return () => {
      pointerDownRef.current = false;
      deferredBlurRef.current = false;
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerEnd, true);
      document.removeEventListener("pointercancel", onPointerEnd, true);
    };
  }, [addOpen]);

  const handleMoveTo = useCallback(async (item: ChecklistItem, fromIndex: number, toIndex: number, announce: boolean) => {
    const previous = itemsRef.current;
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= previous.length || toIndex >= previous.length || fromIndex === toIndex) {
      return;
    }
    const direction = toIndex < fromIndex ? "up" : "down";
    const overId = previous[toIndex].id;
    const optimistic = [...previous];
    const [moved] = optimistic.splice(fromIndex, 1);
    optimistic.splice(toIndex, 0, moved);

    setError(null);
    if (announce) {
      focusGripIdRef.current = item.id;
      setAnnouncement(m.checklist.movedPosition(item.text, toIndex + 1, previous.length));
    }
    setItems(optimistic);

    const result = await callTaskAction(() => moveChecklistItem(taskId, item.id, direction, overId), ACTION_ERROR.update);
    if (!result.ok) {
      setItems(previous);
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      return;
    }
    setItems(result.data.items);
    offerSeriesApply(notify, m, m.checklist.updated, result.data.seriesApply);
  }, [m, notify, taskId]);

  const cleanupDragRef = useRef<() => void>(() => {});

  const updateDragPosition = useCallback((drag: ActiveDrag) => {
    const currentScrollTop = getScrollTop(drag.scrollContainer);
    const deltaY = (drag.lastClientY - drag.startY) + (currentScrollTop - drag.startScrollTop);
    const draggedMid = drag.startMid + deltaY;

    let overIndex = drag.fromIndex;
    if (draggedMid < drag.startMid) {
      for (let i = drag.fromIndex - 1; i >= 0; i--) {
        if (draggedMid < drag.baseMids[i]) overIndex = i;
        else break;
      }
    } else if (draggedMid > drag.startMid) {
      for (let i = drag.fromIndex + 1; i < drag.baseMids.length; i++) {
        if (draggedMid > drag.baseMids[i]) overIndex = i;
        else break;
      }
    }

    drag.overIndex = overIndex;
    setDragVisual({
      itemId: drag.itemId,
      fromIndex: drag.fromIndex,
      overIndex,
      deltaY,
      shiftPx: drag.dragHeight,
    });
  }, []);

  const finishDrag = useCallback((commit: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (drag.rafId !== null) cancelAnimationFrame(drag.rafId);
    cleanupDragRef.current();
    setDragVisual(null);
    if (!commit || drag.overIndex === drag.fromIndex) return;
    const item = itemsRef.current[drag.fromIndex];
    if (!item || item.id !== drag.itemId) return;
    void handleMoveTo(item, drag.fromIndex, drag.overIndex, false);
  }, [handleMoveTo]);

  useEffect(() => {
    return () => {
      if (dragRef.current) {
        if (dragRef.current.rafId !== null) cancelAnimationFrame(dragRef.current.rafId);
        dragRef.current = null;
        cleanupDragRef.current();
      }
    };
  }, []);

  function startDrag(event: React.PointerEvent<HTMLButtonElement>, item: ChecklistItem, fromIndex: number) {
    if (items.length <= 1) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!event.isPrimary) {
      finishDrag(false);
      return;
    }
    if (dragRef.current) {
      finishDrag(false);
      return;
    }

    const rowEl = rowRefs.current.get(item.id);
    if (!rowEl) return;

    const scrollContainer = findScrollContainer(listRef.current);
    const startScrollTop = getScrollTop(scrollContainer);
    const baseMids = items.map((entry) => {
      const el = rowRefs.current.get(entry.id);
      if (!el) return 0;
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2 + startScrollTop;
    });
    const dragHeight = rowEl.getBoundingClientRect().height;
    const drag: ActiveDrag = {
      pointerId: event.pointerId,
      itemId: item.id,
      fromIndex,
      overIndex: fromIndex,
      startY: event.clientY,
      lastClientY: event.clientY,
      startScrollTop,
      scrollContainer,
      dragHeight,
      startMid: baseMids[fromIndex],
      baseMids,
      rafId: null,
    };
    dragRef.current = drag;

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch { /* Pointer capture may be unavailable in synthetic tests. */ }

    const tickAutoScroll = () => {
      const active = dragRef.current;
      if (!active || active.pointerId !== drag.pointerId) return;
      const bounds = active.scrollContainer
        ? active.scrollContainer.getBoundingClientRect()
        : { top: 0, bottom: window.innerHeight };
      let step = 0;
      if (active.lastClientY < bounds.top + AUTO_SCROLL_EDGE_PX) {
        const ratio = Math.min(1, (bounds.top + AUTO_SCROLL_EDGE_PX - active.lastClientY) / AUTO_SCROLL_EDGE_PX);
        step = -Math.ceil(ratio * AUTO_SCROLL_MAX_STEP);
      } else if (active.lastClientY > bounds.bottom - AUTO_SCROLL_EDGE_PX) {
        const ratio = Math.min(1, (active.lastClientY - (bounds.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX);
        step = Math.ceil(ratio * AUTO_SCROLL_MAX_STEP);
      }
      if (step !== 0) {
        scrollByDelta(active.scrollContainer, step);
        updateDragPosition(active);
      }
      active.rafId = requestAnimationFrame(tickAutoScroll);
    };
    drag.rafId = requestAnimationFrame(tickAutoScroll);

    const onMove = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      active.lastClientY = e.clientY;
      updateDragPosition(active);
    };
    const onUp = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      active.lastClientY = e.clientY;
      updateDragPosition(active);
      finishDrag(true);
    };
    const onCancel = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      finishDrag(false);
    };
    const onSecondPointer = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active || e.pointerId === active.pointerId) return;
      finishDrag(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finishDrag(false);
      }
    };

    cleanupDragRef.current = () => {
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onCancel, true);
      document.removeEventListener("pointerdown", onSecondPointer, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };

    document.addEventListener("pointermove", onMove, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onCancel, true);
    document.addEventListener("pointerdown", onSecondPointer, true);
    document.addEventListener("keydown", onKeyDown, true);

    setDragVisual({
      itemId: item.id,
      fromIndex,
      overIndex: fromIndex,
      deltaY: 0,
      shiftPx: dragHeight,
    });
  }

  function submitLines(
    lines: string[],
    restoreTextOnError: string,
    keepFocus: boolean,
    closeOnSuccess = false,
  ): Promise<boolean> {
    if (submission.current) return submission.current;
    if (lines.length === 0) return Promise.resolve(true);
    if (items.length + lines.length > CHECKLIST_LIMIT) {
      setError({ message: "checklistLimit", unauthenticated: false });
      return Promise.resolve(false);
    }
    const oversized = lines.some((line) => [...line].length > CHECKLIST_TEXT_MAX);
    if (oversized) {
      setError({ message: "checklistTextLength", unauthenticated: false });
      return Promise.resolve(false);
    }

    const { payload, nextPending } = prepareChecklistSubmission(pendingDraftIds.current, lines);
    pendingDraftIds.current = nextPending;

    setError(null);
    submittingRef.current = true;
    // Navigation may call this inside a transition; disable add controls immediately.
    flushSync(() => setAdding(true));
    const row = editorRef.current?.closest("li, [data-editor-boundary]");
    row?.setAttribute("aria-busy", "true");
    restoreFocus.current = keepFocus;
    const flight = (async () => {
      try {
        const outcome = await raceWithTimeout(callTaskAction(() => addChecklistItems(taskId, payload), ACTION_ERROR.save));
        if (outcome.timedOut) {
          draftRef.current = restoreTextOnError;
          setDraft(restoreTextOnError);
          setAddOpen(true);
          setError({ message: m.reviewContract.timeout, unauthenticated: false });
          return false;
        }
        const result = outcome.value;
        if (!result.ok) {
          setAddOpen(true);
          draftRef.current = restoreTextOnError;
          setDraft(restoreTextOnError);
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return false;
        }
        pendingDraftIds.current.clear();
        itemsRef.current = result.data.items;
        setItems(result.data.items);
        draftRef.current = "";
        setDraft("");
        if (closeOnSuccess) setAddOpen(false);
        offerSeriesApply(notify, m, m.checklist.added, result.data.seriesApply);
        return true;
      } finally {
        row?.removeAttribute("aria-busy");
        submission.current = null;
        submittingRef.current = false;
        setAdding(false);
      }
    })();
    submission.current = flight;
    return flight;
  }

  async function handleToggle(item: ChecklistItem, nextDone: boolean) {
    const previous = items;
    setError(null);
    setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, done: nextDone } : entry)));
    const result = await callTaskAction(() => toggleChecklistItem(taskId, item.id, nextDone), ACTION_ERROR.update);
    if (!result.ok) {
      setItems(previous);
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      return;
    }
    setItems(result.data.items);
  }

  async function handleRename(item: ChecklistItem, text: string): Promise<boolean> {
    if ([...text].length > CHECKLIST_TEXT_MAX) {
      setError({ message: "checklistTextLength", unauthenticated: false });
      return false;
    }
    setError(null);
    const result = await callTaskAction(() => renameChecklistItem(taskId, item.id, text), ACTION_ERROR.update);
    if (!result.ok) {
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      return false;
    }
    setItems(result.data.items);
    offerSeriesApply(notify, m, m.checklist.updated, result.data.seriesApply);
    return true;
  }

  async function handleDelete(item: ChecklistItem) {
    const previous = items;
    setError(null);
    setItems((current) => current.filter((entry) => entry.id !== item.id));
    const result = await callTaskAction(() => deleteChecklistItem(taskId, item.id), ACTION_ERROR.delete);
    if (!result.ok) {
      setItems(previous);
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      return;
    }
    setItems(result.data.items);
    const undo = result.data.undo;
    if (undo) {
      const seriesApply = result.data.seriesApply;
      notify(
        m.checklist.deleted,
        async () => {
          const restored = await callTaskAction(() => restoreChecklistItem(undo), ACTION_ERROR.save);
          if (!restored.ok) {
            notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
            return;
          }
          setItems(restored.data.items);
          offerSeriesApply(notify, m, m.checklist.restored, restored.data.seriesApply);
        },
        seriesApply
          ? {
              secondaryAction: {
                label: m.series.applyToLater,
                onAction: async () => {
                  const applied = await callTaskAction(() => applySeriesChanges(seriesApply), ACTION_ERROR.update);
                  if (!applied.ok) {
                    notify(applied.error, undefined, { unauthenticated: applied.code === "unauthenticated" });
                    return;
                  }
                  notify(m.series.appliedToLater);
                },
              },
            }
          : undefined,
      );
    }
  }

  return (
    <div ref={editorRef} className="flex flex-col gap-1" data-checklist={isEmpty ? "empty" : "filled"} aria-busy={adding}>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>

      <div className="flex min-h-11 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-ink">{m.checklist.title}</span>
          {adding && <span role="status" className="text-xs text-muted">{m.language.saving}</span>}
          {hasItems && (
            <span className="text-xs font-medium text-muted tabular-nums">
              {doneCount}/{items.length}
            </span>
          )}
        </div>
        <button
          type="button"
          data-checklist-toggle-add=""
          className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-surface text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={m.checklist.addItem}
          aria-expanded={addOpen}
          disabled={items.length >= CHECKLIST_LIMIT}
          onClick={() => {
            setAddOpen(true);
            requestAnimationFrame(() => addRef.current?.focus({ preventScroll: true }));
          }}
        >
          <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      {hasItems && (
        <div ref={listRef} className="rounded-xl border border-line bg-surface">
          {items.map((item, index) => (
            <ChecklistRow
              key={item.id}
              item={item}
              index={index}
              total={items.length}
              rowRef={(el) => {
                if (el) rowRefs.current.set(item.id, el);
                else rowRefs.current.delete(item.id);
              }}
              gripRef={(el) => {
                if (el) gripRefs.current.set(item.id, el);
                else gripRefs.current.delete(item.id);
              }}
              dragVisual={dragVisual}
              onStartDrag={startDrag}
              onToggle={(done) => void handleToggle(item, done)}
              onRename={(text) => handleRename(item, text)}
              onMoveTo={(toIndex, announce) => void handleMoveTo(item, index, toIndex, announce)}
              onDelete={() => void handleDelete(item)}
            />
          ))}
        </div>
      )}

      {addOpen && (
        <div className="flex items-center gap-1.5">
          <textarea
            ref={addRef}
            rows={1}
            data-checklist-add=""
            data-unsaved={draft.trim().length > 0 ? "" : undefined}
            aria-label={m.checklist.addItem}
            placeholder={m.checklist.addItem}
            value={draft}
            disabled={adding}
            onChange={(event) => {
              draftRef.current = event.target.value;
              setDraft(event.target.value);
              if (error) setError(null);
            }}
            onFocus={() => {
              deferredBlurRef.current = false;
              if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
            }}
            onBlur={() => {
              if (submittingRef.current || adding) return;
              // Defer collapsing or committing until after any active click finishes so layout never shifts mid-click.
              deferredBlurRef.current = true;
              if (pointerDownRef.current) return;
              if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => {
                blurTimerRef.current = null;
                flushBlurRef.current();
              }, 0);
            }}
            onPaste={(event) => {
              const text = event.clipboardData.getData("text");
              if (!/\r|\n/.test(text)) return;
              const lines = splitLines(text);
              if (lines.length <= 1) return;
              event.preventDefault();
              const prefixLines = splitLines(draft);
              const allLines = [...prefixLines, ...lines];
              void submitLines(allLines, allLines.join("\n"), true);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                draftRef.current = "";
                setDraft("");
                deferredBlurRef.current = false;
                if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
                setAddOpen(false);
                requestAnimationFrame(() => editorRef.current?.querySelector<HTMLButtonElement>("[data-checklist-toggle-add]")?.focus({ preventScroll: true }));
                return;
              }
              if (event.key !== "Enter" || event.shiftKey) return;
              event.preventDefault();
              event.stopPropagation();
              const lines = splitLines(draft);
              if (lines.length === 0) return;
              void submitLines(lines, draft, true);
            }}
            className="field min-h-11 min-w-0 flex-1 resize-none py-2.5 text-sm leading-snug font-normal [field-sizing:content]"
          />
          {draft.trim().length > 0 && (
            <button
              type="button"
              className="button button-primary min-h-11 shrink-0 px-3 text-sm"
              disabled={adding}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                const lines = splitLines(draft);
                if (lines.length === 0) return;
                void submitLines(lines, draft, true);
              }}
            >
              {m.checklist.add}
            </button>
          )}
        </div>
      )}

      {error && <ActionAlert error={error} />}
    </div>
  );
}
