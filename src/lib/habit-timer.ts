export type HabitClock = { started: number | null; elapsed: number; limit: number | null };

export function elapsedMs(clock: HabitClock, now: number) {
  const delta = clock.started === null ? 0 : Math.max(0, now - clock.started);
  return Math.min(clock.limit ?? Infinity, clock.elapsed + delta);
}

export function readClock(key: string): HabitClock | null {
  try {
    const c = JSON.parse(localStorage.getItem(key) ?? "null");
    const valid = (n: number) => Number.isFinite(n) && n >= 0;
    if (c && valid(c.elapsed) && (c.started === null || valid(c.started))
      && (c.limit === null || (valid(c.limit) && c.limit > 0))) return c;
  } catch { /* Private browsing can disable storage. */ }
  return null;
}
