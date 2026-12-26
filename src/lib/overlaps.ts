import type { TimedItem } from "./schedule.ts";

export function uniqueOverlaps(timed: TimedItem[]) {
  const seen = new Set<string>();
  const pairs: { key: string; target: string; a: string; b: string; start: string; end: string; minutes: number }[] = [];
  for (const item of timed) {
    for (const overlap of item.overlaps) {
      const target = `${item.kind}:${item.id}`;
      const ids = [target, `${overlap.kind}:${overlap.id}`].sort().join("|");
      const key = `${ids}:${overlap.start}:${overlap.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ key, target, a: item.title, b: overlap.title, start: overlap.start, end: overlap.end, minutes: overlap.minutes });
    }
  }
  return pairs.sort((a, b) => a.start.localeCompare(b.start));
}
