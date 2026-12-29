"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { FolderInput } from "lucide-react";
import type { Note, NoteFolder } from "@/lib/notes-types";
import { scrollAtEdge } from "./drag-handle";

export type Source = Note | NoteFolder;
export type StartMove = (event: ReactPointerEvent<HTMLButtonElement>, source: Source) => void;

export function useNotesDrag(move: (source: Source, destination: string | null) => void) {
  const [drag, setDrag] = useState<{ source: Source; top: boolean }>();
  const ghost = useRef<HTMLDivElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  const start: StartMove = (event, source) => {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return;
    const { pointerId, clientX, clientY, currentTarget } = event;
    const mouse = event.pointerType === "mouse";
    let active = false, moved = false, x = clientX, y = clientY, frame = 0;
    let target: HTMLElement | null = null;
    const control = new AbortController();
    const options = { signal: control.signal, capture: true };
    const timer = mouse ? undefined : window.setTimeout(begin, 350);

    function highlight() {
      const element = document.elementFromPoint(x, y);
      const next = element?.closest<HTMLElement>("[data-drop]") ?? null;
      if (target !== next) {
        target?.removeAttribute("data-over");
        target = next;
        target?.setAttribute("data-over", "");
      }
      return element;
    }
    function draw() {
      if (ghost.current) {
        ghost.current.style.left = Math.min(innerWidth - ghost.current.offsetWidth - 8, Math.max(8, x - 32)) + "px";
        ghost.current.style.top = (y < 70 ? y + 24 : y - 58) + "px";
      }
      const pane = highlight()?.closest<HTMLElement>("aside");
      if (pane && moved) scrollAtEdge(pane, y);
      frame = requestAnimationFrame(draw);
    }
    function begin() {
      active = true;
      currentTarget.setPointerCapture(pointerId);
      setDrag({ source, top: clientY > innerHeight / 2 });
      frame = requestAnimationFrame(draw);
    }
    function stop() {
      control.abort();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      cancel.current = null;
      target?.removeAttribute("data-over");
      if (active) setDrag(undefined);
    }
    cancel.current = stop;
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      y = e.clientY;
      if (Math.hypot(x - clientX, y - clientY) > 7) {
        moved = true;
        if (!active && !mouse) return stop();
        if (!active) begin();
      }
      if (active) e.stopPropagation();
    }, options);
    window.addEventListener("touchmove", e => {
      if (active && e.cancelable) e.preventDefault();
    }, { ...options, passive: false });
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      if (active) {
        x = e.clientX;
        y = e.clientY;
        highlight();
        const suppress = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
        window.addEventListener("click", suppress, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", suppress, true), 0);
      }
      const destination = target?.dataset.drop;
      stop();
      if (active && moved && destination !== undefined) move(source, destination || null);
    }, options);
    window.addEventListener("pointercancel", stop, options);
    window.addEventListener("blur", stop, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") stop(); }, options);
  };
  const preview = drag && <div ref={ghost} className="pointer-events-none fixed z-50 flex max-w-[70vw] items-center gap-2 rounded-xl border border-cat-orange bg-surface px-3 py-2 text-sm text-cat-orange shadow-lg">
    <FolderInput size={16} className="shrink-0" /><span className="truncate">{"title" in drag.source ? drag.source.title : drag.source.name}</span>
  </div>;
  return { start, drag, preview };
}
