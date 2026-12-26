export function decidedStorageKey(userId: string, reviewDay: string): string {
  return `orbit:review:decided:${userId}:${reviewDay}`;
}

export function readDecidedIds(key: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

export function clearReviewDecisions(userId: string): void {
  try {
    const prefix = `orbit:review:decided:${userId}:`;
    for (const key of Object.keys(window.sessionStorage)) {
      if (key.startsWith(prefix)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable; the full reload still clears in-memory state.
  }
}
