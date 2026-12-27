"use client";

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
  const gesture = useRef<{ id: number; x: number; y: number; at: number; active: boolean } | null>(null);
  const blockClick = useRef(false);
  const busy = useRef(false);
  const [offset, setOffset] = useState(0);
  const [choices, setChoices] = useState(false);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, setPending] = useState(false);
  const [threshold, setThreshold] = useState(144);
  const [dragging, setDragging] = useState(false);
  const armOrigin = useRef<{ x: number; y: number } | null>(null);
  const [pointerArmed, setPointerArmed] = useState(false);
  const [prevEditing, setPrevEditing] = useState(editing);
  if (prevEditing !== editing) {
    setPrevEditing(editing);
    setPointerArmed(false);
  }
  useEffect(() => {
    armOrigin.current = null;
  }, [editing]);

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

  const icon = unschedule
    ? "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-11 5h6"
    : "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7";
  const canHold = reorder && !editing && !pending;
  return <li ref={row} data-project-task={reorder ? id : undefined}
    aria-describedby={canHold ? "project-drag-hint" : undefined}
    onContextMenu={canHold ? event => event.preventDefault() : undefined}
    onPointerDown={canHold ? event => {
      blockClick.current = false;
      reorder.start(event, () => {
        gesture.current = null;
        blockClick.current = true;
      });
    } : undefined}
    data-overlap={overlap ? "" : undefined} tabIndex={0} className={`group relative overflow-clip ${canHold ? "select-none [-webkit-touch-callout:none]" : ""} ${className}`}
    onPointerEnter={event => {
      if (reorder || editing || event.pointerType === "touch") return;
      setPointerArmed(false);
      armOrigin.current = { x: event.clientX, y: event.clientY };
    }}
    onPointerMove={event => {
      if (reorder || editing || event.pointerType === "touch") return;
      const origin = armOrigin.current;
      if (!origin) {
        armOrigin.current = { x: event.clientX, y: event.clientY };
        return;
      }
      if (!pointerArmed && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4) {
        setPointerArmed(true);
      }
    }}
    onPointerLeave={() => {
      setPointerArmed(false);
      armOrigin.current = null;
    }}
    onKeyDown={event => {
      if (event.target !== event.currentTarget) return;
      if (canHold) reorder.keyDown(event);
      if (event.key === "Delete") { event.preventDefault(); void remove(); }
  }}>
    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-end gap-2 bg-danger px-5 text-surface">
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={icon}/></svg>
      {unschedule ? m.swipeRow.unschedule : offset <= -threshold ? m.swipeRow.releaseToDelete : m.swipeRow.delete}
    </div>
    <div className={`relative bg-surface touch-pan-y transition-transform duration-150 motion-reduce:transition-none ${editing || reorder ? "" : "[@media(hover:hover)]:pr-12"}`} style={{ transform: `translateX(${offset}px)`, transition: dragging ? "none" : undefined, backgroundColor: overlap ? "var(--warn-bg)" : undefined }}
      onClickCapture={event => { if (blockClick.current && (!reorder || event.detail > 0)) { event.preventDefault(); event.stopPropagation(); blockClick.current = false; } }}
      onPointerDown={event => {
        if (!event.isPrimary) { gesture.current = null; blockClick.current = false; setDragging(false); setOffset(0); return; }
        if (!canRemove || pending || event.button !== 0 || (event.target as HTMLElement).closest("form")) return;
        setThreshold(event.currentTarget.clientWidth * .4);
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), active: false };
      }}
      onPointerMove={event => {
        const start = gesture.current;
        if (!start || start.id !== event.pointerId) return;
        const dx = event.clientX - start.x, dy = event.clientY - start.y;
        if (!start.active) {
          if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { gesture.current = null; return; }
          if (dx >= -10 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          start.active = true;
          setDragging(true);
          blockClick.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        setOffset(Math.min(0, dx));
      }}
      onPointerUp={event => {
        const start = gesture.current;
        if (!start || start.id !== event.pointerId) return;
        gesture.current = null;
        setDragging(false);
        setTimeout(() => { blockClick.current = false; }, 0);
        if (start.active) {
          const dx = event.clientX - start.x;
          if (-dx >= threshold || (-dx > 50 && -dx / (performance.now() - start.at) > .6)) void remove();
          else setOffset(0);
        }
      }}
      onPointerCancel={() => { blockClick.current = false; setDragging(false); gesture.current = null; setOffset(0); }}>
      {children}
      <RowEditor open={hint && editing} reveal={false}><p className="px-3 pb-3 text-sm text-muted">{m.swipeRow.swipeHint}</p></RowEditor>
      {/* Touch can synthesize hover before clicking on hybrid devices. */}
      {canRemove && !editing && !reorder && <button type="button" aria-label={unschedule ? m.swipeRow.unschedule + " · " + title : m.common.deleteItem(kind, title)} style={{ backgroundColor: overlap ? "var(--warn-bg)" : undefined }} disabled={pending} onClick={event => { if ((event.nativeEvent as PointerEvent).pointerType === "touch" || event.detail > 1) return; void remove(); }} className={`absolute right-1 top-1 flex size-11 items-center justify-center rounded-lg bg-surface text-muted pointer-events-none opacity-0 hover:text-danger focus:pointer-events-auto focus:opacity-100 [@media(hover:none)]:sr-only ${pointerArmed ? "[@media(hover:hover)]:pointer-events-auto [@media(hover:hover)]:opacity-100" : ""}`}>
        <svg aria-hidden="true" className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={icon}/></svg>
      </button>}
    </div>
    {choices && <div className="relative flex flex-wrap gap-2 bg-surface p-3"><button className="button button-danger" type="button" onClick={() => { setChoices(false); onCancelOccurrence?.(); }}>{m.swipeRow.cancelOccurrence}</button><button className="button button-danger" type="button" onClick={() => void remove(true)}>{m.swipeRow.deleteSeries}</button><button className="button" type="button" onClick={() => setChoices(false)}>{m.swipeRow.keep}</button></div>}
    {error && <div className="relative bg-surface p-3"><ActionAlert error={error}/></div>}
  </li>;
}
