// Keep desktop scroll changes inside the column instead of moving the document.
export function revealInColumn(element: HTMLElement, start = false) {
  const column = element.closest<HTMLElement>("[data-day-scroll]");
  if (!column || !window.matchMedia("(min-width: 960px)").matches) {
    if (start) element.scrollIntoView({ block: "start" });
    return;
  }
  if (element === column) return;
  const box = element.getBoundingClientRect();
  const bounds = column.getBoundingClientRect();
  const top = bounds.top + 64;
  const toastSpace = Number.parseFloat(getComputedStyle(column).getPropertyValue("--toast-space")) || 0;
  const bottom = bounds.bottom - 24 - toastSpace;
  if (start || box.top < top || box.height > bottom - top) column.scrollTop += box.top - top;
  else if (box.bottom > bottom) column.scrollTop += box.bottom - bottom;
}
