"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Task } from "@/db/schema";
import type { ProjectDetail } from "@/lib/projects";
import { findScrollContainer, scrollAtEdge } from "./drag-handle";

type Move = (id: string, stage: string | null, index: number) => void;

export function useProjectDrag(project: ProjectDetail, pending: boolean, move: Move) {
  const [dragging, setDragging] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  const focus = useRef<string | null>(null);
  const groups = [...project.stages, { id: null, tasks: project.unstaged }];

  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => {
    if (!pending && focus.current) {
      document.querySelector<HTMLLIElement>(`[data-project-task="${focus.current}"]`)?.focus();
      focus.current = null;
    }
  }, [pending]);

  function start(event: ReactPointerEvent<HTMLLIElement>, claim: () => void, task: Task, stage: string | null, index: number) {
    if ((event.target as HTMLElement).closest("label, input, textarea, a, button:not([data-item-title])")) return;
    if (pending || cancel.current || !event.isPrimary || event.button !== 0) return;
    const row: HTMLLIElement = event.currentTarget;
    const container = findScrollContainer(row);
    const { pointerId, clientY: origin } = event;
    const startX = event.clientX;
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
      clearTimeout(hold);
      controller.abort();
      cancelAnimationFrame(frame);
      const ghostWasActive = ghost.isConnected;
      ghost.remove();
      line.remove();
      row.style.opacity = "";
      if (ghostWasActive && row.hasPointerCapture(pointerId)) row.releasePointerCapture(pointerId);
      setDragging(false);
      cancel.current = null;
    }

    cancel.current = stop;
    const hold = window.setTimeout(() => {
      if (!row.isConnected) return stop();
      claim();
      row.setPointerCapture(pointerId);
      setDragging(true);
      const rect = row.getBoundingClientRect();
      Object.assign(ghost.style, { left: rect.left + "px", width: rect.width + "px" });
      document.body.append(ghost, line);
      row.style.opacity = "0.4";
      update();
    }, 400);

    // Keep native scrolling until the hold claims this touch.
    row.addEventListener("touchmove", e => {
      if (ghost.isConnected && e.cancelable) e.preventDefault();
    }, { ...options, passive: false });
    window.addEventListener("pointerdown", stop, { ...options, capture: true });
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      y = e.clientY;
      if (!ghost.isConnected) {
        if (Math.hypot(x - startX, y - origin) > 8) stop();
        return;
      }
      if (!frame && Math.abs(y - origin) > 5) frame = requestAnimationFrame(tick);
      update();
    }, options);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      if (frame) {
        x = e.clientX;
        y = e.clientY;
        update();
      }
      stop();
      if (frame && destination) move(task.id, destination.stage, destination.index);
    }, options);
    row.addEventListener("lostpointercapture", e => {
      if (e.target === row && e.pointerId === pointerId) stop();
    }, options);
    window.addEventListener("pointercancel", stop, options);
    window.addEventListener("blur", stop, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") stop(); }, options);
  }

  function reorder(task: Task, stage: string | null, index: number) {
    return {
      start: (event: ReactPointerEvent<HTMLLIElement>, claim: () => void) => start(event, claim, task, stage, index),
      keyDown(event: React.KeyboardEvent<HTMLLIElement>) {
        if (pending) return;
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
      },
    };
  }

  return { reorder, dragging };
}

export type ProjectReorder = ReturnType<ReturnType<typeof useProjectDrag>["reorder"]>;
