"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Task } from "@/db/schema";
import type { ProjectDetail } from "@/lib/projects";
import { useMessages } from "@/lib/i18n/provider";
import { findScrollContainer, GripIcon, scrollAtEdge } from "./drag-handle";

type Move = (id: string, stage: string | null, index: number) => void;

export function useProjectDrag(project: ProjectDetail, pending: boolean, move: Move) {
  const m = useMessages();
  const [dragging, setDragging] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  const focus = useRef<string | null>(null);
  const groups = [...project.stages, { id: null, tasks: project.unstaged }];

  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => {
    if (!pending && focus.current) {
      document.querySelector<HTMLButtonElement>(`[data-project-grip="${focus.current}"]`)?.focus();
      focus.current = null;
    }
  }, [pending]);

  function start(event: ReactPointerEvent<HTMLButtonElement>, task: Task, stage: string | null, index: number) {
    event.stopPropagation();
    if (pending || cancel.current || !event.isPrimary || event.button !== 0) return;
    const button: HTMLButtonElement = event.currentTarget;
    const row = button.closest("li")!;
    const container = findScrollContainer(row);
    const { pointerId, clientY: origin } = event;
    button.setPointerCapture(pointerId);
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const ghost = document.createElement("div");
    ghost.className = "pointer-events-none fixed z-[100] truncate rounded-lg border border-accent bg-surface px-3 py-2 text-sm font-semibold text-ink shadow-lg";
    ghost.textContent = task.title;
    ghost.ariaHidden = "true";
    const line = document.createElement("div");
    line.className = "pointer-events-none fixed z-[101] h-1 rounded-full bg-accent";
    let frame = 0, y = origin, x = event.clientX;
    let destination: { stage: string | null; index: number } | null = null;

    function update() {
      ghost.style.top = (y - 50) + "px";
      const section = document.elementsFromPoint(x, y).find(el => el.hasAttribute("data-project-stage"));
      destination = null;
      line.hidden = true;
      if (!(section instanceof HTMLElement)) return;
      const target = section.dataset.projectStage || null;
      const group = groups.find(g => g.id === target);
      if (!group) return;
      const rows = section.querySelectorAll<HTMLElement>(":scope > div > ul > li");
      const bounds = section.getBoundingClientRect();
      let slot = group.tasks.length;
      let top = bounds.bottom - 4;
      for (let i = 0; i < rows.length; i++) {
        const rect = rows[i].getBoundingClientRect();
        if (y < rect.top + rect.height / 2) {
          slot = i;
          top = rect.top;
          break;
        }
        top = rect.bottom;
      }
      if (target === stage && slot > index) slot--;
      if (target === stage && slot === index) return;
      destination = { stage: target, index: slot };
      line.hidden = false;
      Object.assign(line.style, { left: bounds.left + "px", width: bounds.width + "px", top: (top - 2) + "px" });
    }

    function tick() {
      if (scrollAtEdge(container, y)) update();
      frame = requestAnimationFrame(tick);
    }

    function stop() {
      controller.abort();
      cancelAnimationFrame(frame);
      ghost.remove();
      line.remove();
      row.style.opacity = "";
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
      setDragging(false);
      cancel.current = null;
    }

    cancel.current = stop;
    button.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      y = e.clientY;
      if (!ghost.isConnected) {
        if (Math.abs(y - origin) < 5) return;
        setDragging(true);
        const rect = row.getBoundingClientRect();
        Object.assign(ghost.style, { left: rect.left + "px", width: rect.width + "px" });
        document.body.append(ghost, line);
        row.style.opacity = "0.4";
        frame = requestAnimationFrame(tick);
      }
      update();
    }, options);
    button.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      if (ghost.isConnected) {
        x = e.clientX;
        y = e.clientY;
        update();
      }
      stop();
      if (destination) move(task.id, destination.stage, destination.index);
    }, options);
    button.addEventListener("lostpointercapture", stop, options);
    button.addEventListener("pointercancel", stop, options);
    window.addEventListener("blur", stop, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") stop(); }, options);
  }

  function grip(task: Task, stage: string | null, index: number) {
    return <button type="button" data-project-grip={task.id} disabled={pending}
      aria-label={m.checklist.dragLabel(task.title)} aria-describedby="project-drag-hint" title={m.projects.dragHint}
      className="flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink active:cursor-grabbing"
      onPointerDown={event => start(event, task, stage, index)}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={event => {
        if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key) || cancel.current) return;
        event.preventDefault();
        const current = groups.findIndex(g => g.id === stage);
        const offset = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        const group = groups[current + offset];
        if (!group) return;
        const slot = offset ? group.tasks.length : index + (event.key === "ArrowUp" ? -1 : 1);
        if (!offset && (slot < 0 || slot >= group.tasks.length)) return;
        focus.current = task.id;
        move(task.id, group.id, slot);
      }}>
      <GripIcon />
    </button>;
  }

  return { grip, dragging };
}
