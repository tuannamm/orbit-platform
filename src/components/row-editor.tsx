"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const RowEditorOpen = createContext(true);
export const useRowEditorOpen = () => useContext(RowEditorOpen);

// Preserve the last draft's appearance while its inert editor collapses after a successful save.
export function useRowEditorDraft<T>(draft: T | undefined) {
  const open = useRowEditorOpen();
  const [retained, setRetained] = useState(draft);
  if (draft && draft !== retained) setRetained(draft);
  return open ? draft : retained;
}

let activeRow: HTMLElement | null = null;
let scrollIntentAt = -Infinity;

export function RowEditor({ open, children, reveal = true }: { open: boolean; children: ReactNode; reveal?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(false);
  const [visible, setVisible] = useState(!reveal);
  const [expanded, setExpanded] = useState(false);
  const [ready, setReady] = useState(false);
  const [previousOpen, setPreviousOpen] = useState(open);
  if (previousOpen !== open) {
    setPreviousOpen(open);
    setReady(false);
    if (!open) setExpanded(false);
  }
  if (!visible && present) setPresent(false);
  else if (open && visible && !present) setPresent(true);

  useEffect(() => {
    if (!reveal) return;
    // Hidden day panels can contain another copy of the same task. Only mount its visible editor.
    const element = root.current!;
    const observer = new ResizeObserver(() => setVisible(element.getClientRects().length > 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, [reveal]);

  useLayoutEffect(() => {
    if (!present) return;
    const element = root.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const supported = CSS.supports("grid-template-rows", "0fr") && "inert" in HTMLElement.prototype;
    let frame = 0;
    if (open) {
      // Resolve the collapsed track before changing its target, including on the first mount.
      element.getBoundingClientRect();
      frame = requestAnimationFrame(() => {
        setExpanded(true);
        if (reduced || !supported) setReady(true);
      });
    }
    const timer = window.setTimeout(() => {
      if (open) setReady(true);
      else setPresent(false);
    }, reduced || !supported ? 0 : open ? 260 : 180);
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [open, present]);

  useEffect(() => {
    if (!reveal) return;
    const interrupt = () => { scrollIntentAt = performance.now(); };
    document.addEventListener("touchmove", interrupt, { passive: true });
    document.addEventListener("wheel", interrupt, { passive: true });
    return () => {
      document.removeEventListener("touchmove", interrupt);
      document.removeEventListener("wheel", interrupt);
    };
  }, [reveal]);

  useLayoutEffect(() => {
    if (!reveal || !present) return;
    const row = root.current?.closest<HTMLElement>("li");
    if (!row) return;
    if (!open) {
      window.dispatchEvent(new Event("orbit:row-motion"));
      return;
    }
    activeRow = row;
    const column = matchMedia("(min-width: 960px)").matches ? row.closest<HTMLElement>("[data-day-scroll]") : null;
    const bounds = column?.getBoundingClientRect();
    const top = (bounds?.top ?? 0) + 72;
    const bottom = bounds?.bottom ?? window.innerHeight;
    const initial = row.getBoundingClientRect().top;
    const target = Math.max(top, Math.min(initial, bottom - 200));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let interrupted = performance.now() - scrollIntentAt < 180;
    let frame = 0;
    let until = performance.now() + 280;
    const began = performance.now();
    function interrupt() { interrupted = true; }
    function extend() { until = performance.now() + 240; }
    function follow(now: number) {
      if (interrupted || activeRow !== row || !row!.isConnected) return;
      const progress = reduced ? 1 : Math.min(1, (now - began) / 220);
      const desired = initial + (target - initial) * (1 - (1 - progress) ** 3);
      const delta = row!.getBoundingClientRect().top - desired;
      if (Math.abs(delta) > .5) {
        if (column) column.scrollBy({ top: delta, behavior: "instant" });
        else window.scrollBy({ top: delta, behavior: "instant" });
      }
      if (!reduced && now < until) frame = requestAnimationFrame(follow);
      else frame = 0;
    }
    function motion() {
      extend();
      if (!frame) frame = requestAnimationFrame(follow);
    }
    frame = requestAnimationFrame(follow);
    document.addEventListener("pointerdown", interrupt, true);
    document.addEventListener("wheel", interrupt, { passive: true });
    document.addEventListener("touchmove", interrupt, { passive: true });
    document.addEventListener("keydown", interrupt, true);
    window.addEventListener("orbit:row-motion", motion);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", interrupt, true);
      document.removeEventListener("wheel", interrupt);
      document.removeEventListener("touchmove", interrupt);
      document.removeEventListener("keydown", interrupt, true);
      window.removeEventListener("orbit:row-motion", motion);
      if (activeRow === row) activeRow = null;
    };
  }, [open, present, reveal]);

  return <div ref={root} className="row-editor" data-expanded={open && expanded ? "true" : "false"} data-ready={open && ready ? "true" : "false"}
    inert={!open || !ready} aria-hidden={!open || !ready}
    onTransitionEnd={event => {
      if (event.target !== event.currentTarget || event.propertyName !== "grid-template-rows") return;
      if (open) setReady(true);
      else setPresent(false);
    }}>
    <div className="row-editor-clip"><div className="row-editor-content">
      <RowEditorOpen value={open}>{present && children}</RowEditorOpen>
    </div></div>
  </div>;
}
