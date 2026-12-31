"use client";

import { useEffect, useRef, useState, useTransition, type HTMLAttributes } from "react";
import { updateTodayTasks } from "@/app/review-actions";
import type { Task } from "@/db/schema";
import type { BulkDecision } from "@/lib/review";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { addDaysIso } from "@/lib/ui-dates";
import { useMessages } from "@/lib/i18n/provider";
import { ActionAlert, type InlineError } from "./action-alert";

export function useBulkPress(tasks: Task[], saveDrafts: () => Promise<boolean>) {
  const [first, setFirst] = useState("");
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  function cancel() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancel, []);
  function taskId(target: EventTarget) {
    const id = (target as Element).closest("[data-item-title]")?.closest<HTMLElement>("[data-task-id]")?.dataset.taskId;
    return id && tasks.some(task => task.id === id) ? id : null;
  }
  async function open(id: string) {
    if (await saveDrafts()) setFirst(id);
  }
  const handlers: HTMLAttributes<HTMLDivElement> = {
    onPointerDown(e) {
      cancel();
      const id = taskId(e.target);
      if (!id || !e.isPrimary || e.button !== 0) return;
      press.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => void open(id), 500) };
    },
    onPointerMove(e) {
      const start = press.current;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
    },
    onScroll: cancel, onPointerUp: cancel, onPointerCancel: cancel, onPointerLeave: cancel,
    onContextMenu(e) { if (taskId(e.target)) e.preventDefault(); },
    onKeyDownCapture(e) {
      const id = taskId(e.target);
      if (id && e.shiftKey && e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        void open(id);
      }
    },
  };
  return { handlers, first, close: () => setFirst("") };
}

export function BulkTasks({ tasks, first, today, close }: {
  tasks: Task[]; first: string; today: string; close: () => void;
}) {
  const { bulkTasks: m, dayView } = useMessages();
  const ref = useRef<HTMLDialogElement>(null);
  const [ids, setIds] = useState([first]);
  const [date, setDate] = useState("");
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, start] = useTransition();
  const tomorrow = addDaysIso(today, 1);
  const chosen = tasks.filter(t => ids.includes(t.id));
  useEffect(() => {
    ref.current?.showModal();
    ref.current?.querySelector("input:checked")?.scrollIntoView({ block: "nearest" });
  }, []);

  function apply(decision: BulkDecision) {
    setError(null);
    start(async () => {
      const result = await callTaskAction(() => updateTodayTasks(ids, today, decision), ACTION_ERROR.update);
      if (result.ok) ref.current?.close();
      else setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
    });
  }

  return <dialog ref={ref} aria-label={m.selected(chosen.length)} onClose={close}
    onCancel={e => { if (pending) e.preventDefault(); }}
    className="m-auto max-h-[88dvh] w-[min(94vw,32rem)] flex-col overflow-hidden rounded-2xl border border-line bg-bg text-ink backdrop:bg-black/50 open:flex">
    <div className="flex items-center justify-between px-4">
      <h2 className="font-semibold" aria-live="polite">{pending ? m.saving : m.selected(chosen.length)}</h2>
      <button className="min-h-12 text-sm text-muted" disabled={pending} onClick={() => ref.current?.close()}>{dayView.close}</button>
    </div>
    <div className="min-h-0 divide-y divide-line overflow-y-auto overscroll-contain bg-surface text-sm">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 font-medium text-accent">
        <input type="checkbox" disabled={pending} checked={chosen.length === tasks.length}
          onChange={e => setIds(e.target.checked ? tasks.map(t => t.id) : [])} />{m.selectAll}
      </label>
      {tasks.map(task => <label key={task.id} className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 wrap-anywhere has-checked:bg-surface-2">
        <input type="checkbox" className="shrink-0" checked={ids.includes(task.id)} disabled={pending}
          onChange={e => setIds(e.target.checked ? [...ids, task.id] : ids.filter(id => id !== task.id))} />
        {task.title}
      </label>)}
    </div>
    {error && <ActionAlert error={error} />}
    <fieldset className="grid min-w-0 grid-cols-2 gap-2 border-t border-line p-3 text-sm" disabled={pending || !chosen.length || chosen.length !== ids.length}>
      <button className="button button-primary" onClick={() => apply({ to: "done" })}>{m.done}</button>
      <button className="button" disabled={!chosen.some(t => t.plannedDate)} onClick={() => apply({ to: "inbox" })}>{m.unschedule}</button>
      <input type="date" className="field min-w-0" aria-label={m.anotherDay} min={tomorrow} value={date || tomorrow} onChange={e => setDate(e.target.value)} />
      <button className="button" disabled={!!date && date < tomorrow} onClick={() => apply({ to: "date", date: date || tomorrow })}>
        {date && date !== tomorrow ? m.move : m.tomorrow}
      </button>
    </fieldset>
  </dialog>;
}
