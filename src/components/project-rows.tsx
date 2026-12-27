"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { moveProject } from "@/app/actions";
import { useMessages } from "@/lib/i18n/provider";
import type { ProjectSummary } from "@/lib/projects";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { ActionAlert, type InlineError } from "./action-alert";
import { findScrollContainer, GripIcon, scrollAtEdge } from "./drag-handle";

type Drag = { from: number; to: number; offset: number; height: number };

function moved<T>(items: T[], from: number, to: number) {
  const next = items.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** One list of projects or courses that the user can put in their own order. */
export function ProjectRows({ projects, children }: { projects: ProjectSummary[]; children: (project: ProjectSummary) => ReactNode }) {
  const m = useMessages();
  const [rows, setRows] = useOptimistic(projects);
  const [pending, startTransition] = useTransition();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [error, setError] = useState<InlineError | null>(null);
  const [notice, setNotice] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  function move(from: number, to: number) {
    const project = rows[from];
    if (pending || from === to || to < 0 || to >= rows.length) return;
    setError(null);
    startTransition(async () => {
      setRows(moved(rows, from, to));
      const result = await callTaskAction(() => moveProject(project.id, to), ACTION_ERROR.save);
      if (result.ok) setNotice(m.checklist.movedPosition(project.name, to + 1, rows.length));
      else setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
    });
  }

  function start(event: ReactPointerEvent<HTMLButtonElement>, from: number) {
    if (pending || cancel.current || !event.isPrimary || event.button !== 0 || !list.current) return;
    const { pointerId, clientY: origin } = event;
    const container = findScrollContainer(list.current);
    const scrolled = () => container ? container.scrollTop : window.scrollY;
    const startScroll = scrolled();
    const bounds = Array.from(list.current.children, row => row.getBoundingClientRect());
    const { height } = bounds[from];
    const middle = bounds.map(rect => rect.top + rect.height / 2);
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    let y = origin, to = from, frame = 0;

    function update() {
      const offset = y - origin + scrolled() - startScroll;
      const at = middle[from] + offset;
      to = middle.filter((value, i) => i !== from && (i < from ? value <= at : value < at)).length;
      // The row stays inside its list, even when the pointer leaves it.
      const inside = Math.min(bounds[bounds.length - 1].bottom - bounds[from].bottom, Math.max(bounds[0].top - bounds[from].top, offset));
      setDrag({ from, to, offset: inside, height });
    }
    function tick() {
      if (scrollAtEdge(container, y)) update();
      frame = requestAnimationFrame(tick);
    }
    function stop() {
      controller.abort();
      cancelAnimationFrame(frame);
      cancel.current = null;
      setDrag(null);
    }
    cancel.current = stop;
    event.currentTarget.setPointerCapture(pointerId);
    update();
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      if (!frame && Math.abs(y - origin) > 5) frame = requestAnimationFrame(tick);
      update();
    }, options);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      update();
      stop();
      move(from, to);
    }, options);
    window.addEventListener("pointerdown", stop, options);
    window.addEventListener("pointercancel", stop, options);
    window.addEventListener("blur", stop, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") stop(); }, options);
  }

  function shift(index: number) {
    if (!drag) return undefined;
    if (index === drag.from) return `translateY(${drag.offset}px)`;
    if (index > drag.from && index <= drag.to) return `translateY(${-drag.height}px)`;
    if (index < drag.from && index >= drag.to) return `translateY(${drag.height}px)`;
    return undefined;
  }

  return <>
    <span role="status" className="sr-only">{notice}</span>
    {error && <ActionAlert error={error} className="mb-1.5" />}
    <ul ref={list} aria-busy={pending} className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {rows.map((project, index) => <li key={project.id} style={{ transform: shift(index) }}
        className={`flex bg-surface ${drag?.from === index ? "relative z-10 rounded-lg shadow-lg outline-1 -outline-offset-1 outline-accent" : drag ? "transition-transform duration-150 motion-reduce:transition-none" : ""}`}>
        {rows.length > 1 && <button type="button" aria-label={m.checklist.dragLabel(project.name)} aria-disabled={pending}
          className="flex w-11 shrink-0 cursor-grab touch-none select-none items-center justify-center text-muted hover:bg-surface-2 hover:text-ink active:cursor-grabbing"
          onPointerDown={event => start(event, index)}
          onKeyDown={event => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const grip = event.currentTarget;
            move(index, index + (event.key === "ArrowUp" ? -1 : 1));
            requestAnimationFrame(() => grip.focus());
          }}><GripIcon /></button>}
        <div className={`min-w-0 flex-1 ${rows.length > 1 ? "[&>a]:pl-0" : ""}`}>{children(project)}</div>
      </li>)}
    </ul>
  </>;
}
