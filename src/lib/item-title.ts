export type TitleTap = { at: number; x: number; y: number };

export function isTitleDoubleTap(previous: TitleTap | null, next: TitleTap) {
  return previous !== null && next.at > previous.at && next.at - previous.at <= 350
    && Math.hypot(next.x - previous.x, next.y - previous.y) <= 24;
}
