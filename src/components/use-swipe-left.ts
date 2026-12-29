import { useRef, useState, type HTMLAttributes } from "react";

export function useSwipeLeft(enabled: boolean, onSwipe: () => void, reorder = false, insideForm = false) {
  const gesture = useRef<{ id: number; x: number; y: number; at: number; active: boolean } | null>(null);
  const blockClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [threshold, setThreshold] = useState(144);
  const [dragging, setDragging] = useState(false);
  const handlers: HTMLAttributes<HTMLDivElement> = {
    onClickCapture(event) { if (blockClick.current && (!reorder || event.detail > 0)) { event.preventDefault(); event.stopPropagation(); blockClick.current = false; } },
    onPointerDown(event) {
      if (!event.isPrimary) { gesture.current = null; blockClick.current = false; setDragging(false); setOffset(0); return; }
      if (!enabled || event.button !== 0 || (!insideForm && (event.target as HTMLElement).closest("form"))) return;
      setThreshold(event.currentTarget.clientWidth * .4);
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), active: false };
    },
    onPointerMove(event) {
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
    },
    onPointerUp(event) {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      gesture.current = null;
      setDragging(false);
      setTimeout(() => { blockClick.current = false; }, 0);
      if (start.active) {
        const dx = event.clientX - start.x;
        setOffset(0);
        if (enabled && (-dx >= threshold || (-dx > 50 && -dx / (performance.now() - start.at) > .6))) onSwipe();
      }
    },
    onPointerCancel() { blockClick.current = false; setDragging(false); gesture.current = null; setOffset(0); }
  };
  return { gesture, blockClick, offset, setOffset, threshold, dragging, handlers };
}
