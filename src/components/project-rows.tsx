"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { moveProject } from "@/app/actions";
import { useMessages } from "@/lib/i18n/provider";
import type { ProjectSummary } from "@/lib/projects";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { ActionAlert, type InlineError } from "./action-alert";
import { findScrollContainer, scrollAtEdge } from "./drag-handle";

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
  const hintId = useId();
  const blockClick = useRef(false);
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

  function start(event: ReactPointerEvent<HTMLLIElement>, from: number) {
    blockClick.current = false;
    if (rows.length < 2 || pending || cancel.current || !event.isPrimary || event.button !== 0 || !list.current) return;
    const row = event.currentTarget;
    const { pointerId, clientX: startX, clientY: origin } = event;
    const container = findScrollContainer(list.current);
    const scrolled = () => container ? container.scrollTop : window.scrollY;
    const startScroll = scrolled();
    const bounds = Array.from(list.current.children, row => row.getBoundingClientRect());
    const { height } = bounds[from];
    const middle = bounds.map(rect => rect.top + rect.height / 2);
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    let y = origin, to = from, frame = 0, held = false;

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
      clearTimeout(hold);
      controller.abort();
      cancelAnimationFrame(frame);
      cancel.current = null;
      setDrag(null);
    }
    cancel.current = stop;
    // Until the hold ends, the touch still belongs to scrolling and to the link.
    const hold = window.setTimeout(() => {
      if (!row.isConnected) return stop();
      held = blockClick.current = true;
      row.setPointerCapture(pointerId);
      update();
    }, 400);
    row.addEventListener("touchmove", e => { if (held && e.cancelable) e.preventDefault(); }, { signal: controller.signal, passive: false });
    row.addEventListener("contextmenu", e => e.preventDefault(), options);
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      y = e.clientY;
      if (!held) {
        if (Math.hypot(e.clientX - startX, y - origin) > 8) stop();
        return;
      }
      if (!frame && Math.abs(y - origin) > 5) frame = requestAnimationFrame(tick);
      update();
    }, options);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      if (!held) return stop();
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
    <span id={hintId} hidden>{m.projects.reorderHint}</span>
    {error && <ActionAlert error={error} className="mb-1.5" />}
    <ul ref={list} aria-busy={pending} className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {rows.map((project, index) => <li key={project.id} style={{ transform: shift(index) }}
        aria-describedby={rows.length > 1 ? hintId : undefined}
        className={`select-none bg-surface [&_a]:[-webkit-touch-callout:none] ${drag?.from === index ? "relative z-10 cursor-grabbing rounded-lg shadow-lg outline-1 -outline-offset-1 outline-accent" : drag ? "transition-transform duration-150 motion-reduce:transition-none" : ""}`}
        onPointerDown={event => start(event, index)}
        onDragStart={event => event.preventDefault()}
        onClickCapture={event => {
          if (!blockClick.current || event.detail === 0) return;
          blockClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={event => {
          if (rows.length < 2 || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          const link = event.target as HTMLElement;
          move(index, index + (event.key === "ArrowUp" ? -1 : 1));
          requestAnimationFrame(() => link.focus());
        }}>{children(project)}</li>)}
    </ul>
  </>;
}
