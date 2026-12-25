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
