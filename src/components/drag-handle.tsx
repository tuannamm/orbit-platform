const AUTO_SCROLL_EDGE_PX = 56;
const AUTO_SCROLL_MAX_STEP = 12;

export function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const style = getComputedStyle(node);
    if ((style.overflowY === "auto" || style.overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export function scrollAtEdge(container: HTMLElement | null, y: number) {
  const bounds = container
    ? container.getBoundingClientRect()
    : { top: 0, bottom: window.innerHeight };
  let step = 0;
  if (y < bounds.top + AUTO_SCROLL_EDGE_PX) {
    const ratio = Math.min(1, (bounds.top + AUTO_SCROLL_EDGE_PX - y) / AUTO_SCROLL_EDGE_PX);
    step = -Math.ceil(ratio * AUTO_SCROLL_MAX_STEP);
  } else if (y > bounds.bottom - AUTO_SCROLL_EDGE_PX) {
    const ratio = Math.min(1, (y - (bounds.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX);
    step = Math.ceil(ratio * AUTO_SCROLL_MAX_STEP);
  }
  if (!step) return false;
  if (container) container.scrollTop += step;
  else window.scrollBy(0, step);
  return true;
}

export function GripIcon() {
  return (
    <svg className="size-5 pointer-events-none" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <circle cx="7" cy="5" r="1.5" />
      <circle cx="13" cy="5" r="1.5" />
      <circle cx="7" cy="10" r="1.5" />
      <circle cx="13" cy="10" r="1.5" />
      <circle cx="7" cy="15" r="1.5" />
      <circle cx="13" cy="15" r="1.5" />
    </svg>
  );
}
