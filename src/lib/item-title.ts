export const TITLE_DOUBLE_TAP_MS = 350;

export type TitleTap = { at: number; x: number; y: number };

export function isTitleDoubleTap(previous: TitleTap | null, next: TitleTap) {
  return previous !== null && next.at > previous.at && next.at - previous.at <= TITLE_DOUBLE_TAP_MS
    && Math.hypot(next.x - previous.x, next.y - previous.y) <= 24;
}

export function isTitleTap(start: TitleTap | null, end: TitleTap) {
  return start !== null && end.at >= start.at && end.at - start.at <= TITLE_DOUBLE_TAP_MS
    && Math.hypot(end.x - start.x, end.y - start.y) <= 10;
}
