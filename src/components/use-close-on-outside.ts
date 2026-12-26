"use client";

import { useEffect, useRef } from "react";
import { revealInColumn } from "@/lib/scroll-column";

// Clicks in these never close an open editor: dialogs and their backdrops, links, navigation, toasts.
const KEEP = "dialog, a[href], nav, [data-keep-editors]";

// A row editor closes on a completed click outside its row, or Escape, by submitting its own form.
export function useCloseOnOutside(enabled = true) {
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const form = ref.current;
    const row = form?.closest("li, [data-editor-boundary]");
    if (!enabled || !form || !row || form.closest("dialog")) return;
    let down: { x: number; y: number; inside: boolean } | null = null;
    let closing: { escaped: boolean; tapped: Element | null } | null = null;

    function close(next: NonNullable<typeof closing>) {
      setTimeout(() => {
        // A half-typed new category lives outside the draft, so keep the editor rather than lose it.
        if (!form!.isConnected || form!.dataset.editorOpen !== "true" || row!.querySelector("[data-unsaved]:not([data-checklist-add])")) return;
        closing = next;
        form!.requestSubmit();
      });
    }
    function onPointerDown(event: PointerEvent) {
      const inside = event.composedPath().includes(row!);
      if (inside) closing = null;
      down = { x: event.clientX, y: event.clientY, inside };
    }
    function onClick(event: MouseEvent) {
      const start = down;
      down = null;
      // composedPath still lists elements that this same click removes from the page.
      if (event.composedPath().some(node => node === row || (node instanceof Element && node.matches(KEEP)))) return;
      // Not a tap: the gesture began inside, or it dragged (scroll, swipe, text selection).
      if (start && event.detail > 0 && (start.inside || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10)) return;
      close({ escaped: false, tapped: (event.target as Element).closest("li") });
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof HTMLSelectElement || document.querySelector("dialog[open]")) return;
      close({ escaped: true, tapped: null });
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown);
      const done = closing;
      if (!done) return;
      requestAnimationFrame(() => {
        if (done.escaped) (row.querySelector<HTMLElement>('button[aria-expanded="false"]') ?? (row as HTMLElement)).focus({ preventScroll: true });
        // This editor collapsing moves the page: bring the row that was tapped back into view.
        if (done.tapped?.isConnected && !done.tapped.querySelector(".row-editor") && done.tapped.querySelector("[data-editor-open]")) {
          const { top } = done.tapped.getBoundingClientRect();
          if (done.tapped.closest("[data-day-scroll]") && window.matchMedia("(min-width: 960px)").matches) revealInColumn(done.tapped as HTMLElement);
          else if (top < 72 || top > window.innerHeight - 200) window.scrollBy(0, top - 72);
        }
      });
    };
  }, [enabled]);

  return ref;
}
