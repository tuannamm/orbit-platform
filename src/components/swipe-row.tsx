"use client";

import { useSwipeLeft } from "./use-swipe-left";
import type { Task } from "@/db/schema";
import { useProjectChoices } from "./project-store";
import type { ProjectReorder } from "./project-drag";
import { RowEditor } from "./row-editor";
import { useMessages } from "@/lib/i18n/provider";
import { useEffect, useRef, useState } from "react";
import { deleteEvent, deleteTask, restoreEvent, restoreTask, updateTask } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { useDraftStore } from "@/components/draft-store";
import { useUndo } from "@/components/undo-toast";
import { ACTION_ERROR, callTaskAction, type ActionResult } from "@/lib/tasks";

export function SwipeRow({ task, courseId, reorder, children, id, title, kind, editing = false, weekly = false, onCancelOccurrence, onDelete, overlap = false, className = "" }: {
  children: React.ReactNode; id: string; title: string; kind: "task" | "event" | "category"; onDelete?: () => Promise<ActionResult>;
  task?: Task;
  courseId?: string;
  reorder?: ProjectReorder;
  overlap?: boolean;
  editing?: boolean; weekly?: boolean; onCancelOccurrence?: () => void; className?: string;
}) {
  const m = useMessages();
  const projects = useProjectChoices();
  const unschedule = !courseId && task && projects.some(p => p.course && p.id === task.projectId);
  const canRemove = !unschedule || (!editing && !!task?.plannedDate);
  const { notify } = useUndo();
  const { setDraftHidden } = useDraftStore();
  const row = useRef<HTMLLIElement>(null);
  const busy = useRef(false);
  const [choices, setChoices] = useState(false);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, setPending] = useState(false);
  const { gesture, blockClick, offset, setOffset, threshold, dragging, handlers } =
    useSwipeLeft(canRemove && !pending, () => void remove(), !!reorder);
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!editing || kind !== "task" || unschedule) return;
    const key = `orbit:swipe-hint:${document.querySelector("[data-user-id]")?.getAttribute("data-user-id")}`;
    try {
      if (!localStorage.getItem(key)) {
        queueMicrotask(() => setHint(true));
        localStorage.setItem(key, "1");
      }
    } catch { /* Storage may be unavailable in private browsing. */ }
    return () => setHint(false);
  }, [editing, kind, unschedule]);

  async function remove(series = false) {
    if (!canRemove || busy.current) return;
    if (weekly && !series) { setChoices(true); setOffset(0); return; }
    busy.current = true;
    setPending(true);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setOffset(-(row.current?.clientWidth ?? 400));
    setError(null);
    const next = row.current?.nextElementSibling?.querySelector<HTMLElement>("button, [tabindex]");
    const result = await callTaskAction(() => onDelete ? onDelete() : kind === "task" ? deleteTask(id, courseId) : deleteEvent(id), ACTION_ERROR.delete);
    if (!result.ok) {
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      setOffset(0);
    } else if (unschedule && task?.plannedDate) {
      setOffset(0);
      const form = new FormData();
      form.set("plannedDate", task.plannedDate);
      form.set("startTime", task.startTime?.slice(0, 5) ?? "");
      notify(m.swipeRow.unscheduled, async () => {
        const restored = await callTaskAction(() => updateTask(id, form), ACTION_ERROR.save);
        if (!restored.ok) notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
      });
    } else if (kind !== "category") {
      setDraftHidden(`${kind}:${id}`, true);
      if (kind === "task") {
        try { localStorage.setItem(`orbit:swipe-hint:${document.querySelector("[data-user-id]")?.getAttribute("data-user-id")}`, "1"); } catch { /* Storage may be unavailable. */ }
      }
      next?.focus();
      notify(kind === "task" ? m.swipeRow.taskDeleted : m.swipeRow.appointmentDeleted, async () => {
        const restored = await callTaskAction(() => kind === "task" ? restoreTask(id) : restoreEvent(id), ACTION_ERROR.save);
        if (restored.ok) setDraftHidden(`${kind}:${id}`, false);
        if (!restored.ok) notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
      });
    }
    busy.current = false;
    setPending(false);
  }

  const canHold = reorder && !editing && !pending;
  return <li ref={row} data-task-id={task && !editing && !pending ? id : undefined} data-project-task={reorder ? id : undefined}
    aria-describedby={canHold ? "project-drag-hint" : undefined}
    onContextMenu={canHold ? event => event.preventDefault() : undefined}
    onPointerDown={canHold ? event => {
      blockClick.current = false;
      reorder.start(event, () => {
        gesture.current = null;
        blockClick.current = true;
      });
    } : undefined}
    data-overlap={overlap ? "" : undefined} tabIndex={0} aria-keyshortcuts={canRemove ? "Delete" : undefined} className={`group relative overflow-clip ${canHold ? "select-none [-webkit-touch-callout:none]" : ""} ${className}`}
    onKeyDown={event => {
      if (event.target !== event.currentTarget) return;
      if (canHold) reorder.keyDown(event);
      if (event.key === "Delete") { event.preventDefault(); void remove(); }
  }}>
    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-end bg-danger px-5 text-surface">
      {unschedule ? m.swipeRow.unschedule : offset <= -threshold ? m.swipeRow.releaseToDelete : m.swipeRow.delete}
    </div>
    <div className="relative bg-surface touch-pan-y transition-transform duration-150 motion-reduce:transition-none" style={{ transform: `translateX(${offset}px)`, transition: dragging ? "none" : undefined, backgroundColor: overlap ? "var(--warn-bg)" : undefined }}
      {...handlers}>
      {children}
      <RowEditor open={hint && editing} reveal={false}><p className="px-3 pb-3 text-sm text-muted">{m.swipeRow.swipeHint}</p></RowEditor>
      {canRemove && !editing && !reorder && (
        <button type="button" className="sr-only" tabIndex={-1} disabled={pending} onClick={() => void remove()}>
          {unschedule ? m.swipeRow.unschedule + " · " + title : m.common.deleteItem(kind, title)}
        </button>
      )}
    </div>
    {choices && <div className="relative flex flex-wrap gap-2 bg-surface p-3"><button className="button button-danger" type="button" onClick={() => { setChoices(false); onCancelOccurrence?.(); }}>{m.swipeRow.cancelOccurrence}</button><button className="button button-danger" type="button" onClick={() => void remove(true)}>{m.swipeRow.deleteSeries}</button><button className="button" type="button" onClick={() => setChoices(false)}>{m.swipeRow.keep}</button></div>}
    {error && <div className="relative bg-surface p-3"><ActionAlert error={error}/></div>}
  </li>;
}
