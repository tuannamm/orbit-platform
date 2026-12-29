import type { habitEntries, habits } from "../db/schema.ts";
import { isHabitDue } from "./habit-schedule.ts";

type Habit = Pick<typeof habits.$inferSelect, "id" | "name" | "direction" | "measure" | "target" | "period" | "unit"
  | "archivedAt" | "pausedAt" | "startDate" | "frequency" | "days" | "intervalDays">;
type Entry = Pick<typeof habitEntries.$inferSelect, "id" | "habitId" | "date" | "amount" | "recordedAt">;

// Compare the same day regardless of query order or the tracker's wider date range.
export function reviewRevision(habits: Habit[], entries: Entry[], date: string) {
  const due = habits.filter(h => !h.archivedAt && !h.pausedAt && isHabitDue(h, date));
  const ids = new Set(due.map(h => h.id));
  const rows = entries.filter(e => e.date === date && ids.has(e.habitId));
  return JSON.stringify([
    date,
    due.map(h => [h.id, h.name, h.direction, h.measure, h.target, h.period, h.unit]).sort(),
    rows.map(e => [e.id, e.habitId, e.amount, e.recordedAt]).sort(),
  ]);
}

export function historyRows<T extends { date: string; id: string; amount: string; note: string | null; recordedAt: Date }>(
  entries: T[], reviews: { date: string; zeroIds: string[]; closedAt: Date }[], id: string,
) {
  const zeros = reviews.filter(r => r.zeroIds.includes(id))
    .map(r => ({ id: r.date, date: r.date, amount: null, recordedAt: r.closedAt, note: null }));
  return [...entries, ...zeros].sort((a, b) => a.date.localeCompare(b.date));
}
