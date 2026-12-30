import type { ListedObject } from "./storage.ts";

export type OwnedFile = { app: "Plan" | "Notes" | "Journal"; id: string; day?: string; preview?: string; name: string };

export function storageUsage(objects: ListedObject[], owned: Map<string, OwnedFile>) {
  const apps = { Plan: 0, Notes: 0, Journal: 0 };
  let total = 0, other = 0;
  const files: (OwnedFile & { size: number })[] = [];
  for (const { key, size } of objects) {
    if (size === undefined || !Number.isSafeInteger(size) || size < 0) throw new Error("Invalid storage size");
    total += size;
    const file = owned.get(key);
    if (!file) {
      other += size;
      continue;
    }
    apps[file.app] += size;
    files.push({ ...file, size });
  }
  return { total, apps, other, largest: files.sort((a, b) => b.size - a.size) };
}

export function storageWarning(used: number, capacity: number) {
  const ratio = used / capacity;
  return ratio >= 0.95 ? "critical" : ratio >= 0.8 ? "warning" : null;
}
