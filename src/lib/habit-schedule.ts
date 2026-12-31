import type { habits } from "../db/schema.ts";
import { diffDays } from "./schedule.ts";
import { addDaysIso, nextMondayIso, parseIsoDate, shiftMonthKey } from "./ui-dates.ts";

type Schedule = Pick<typeof habits.$inferSelect, "startDate" | "frequency" | "days" | "intervalDays">;

export function isYesNoHabit(habit: Pick<typeof habits.$inferSelect, "direction" | "period" | "measure" | "target" | "binaryLimit">) {
  return habit.measure === "check" && habit.period === "day" &&
    (habit.direction === "build" ? Number(habit.target) === 1 : habit.binaryLimit && Number(habit.target) === 0);
}

export function yesNoStatus(direction: "build" | "limit", total: number, skipped: boolean, confirmedZero = false) {
  if (skipped) return "skipped";
  if (!total && !confirmedZero) return "missing";
  return (direction === "build") === (total > 0) ? "met" : "missed";
}

export function canLogHabit(date: string, today: string) {
  return date === today || date === addDaysIso(today, -1);
}

export function isHabitDue(habit: Schedule, date: string) {
  if (date < habit.startDate) return false;
  switch (habit.frequency) {
    case "daily": return true;
    case "interval": return diffDays(habit.startDate, date) % habit.intervalDays === 0;
    case "weekdays": return habit.days.includes(parseIsoDate(date).dayOfWeek || 7);
    case "monthdays": return habit.days.includes(parseIsoDate(date).day);
  }
}

// A week can straddle two months. Both monthly totals must include off-screen entries.
export function trackerRange(date: string) {
  const next = nextMondayIso(date);
  const first = addDaysIso(next, -7);
  const last = addDaysIso(next, -1);
  return {
    from: first.slice(0, 7) + "-01",
    to: addDaysIso(shiftMonthKey(last.slice(0, 7), 1) + "-01", -1),
  };
}

export function reviewRange(selected: string, today: string) {
  const range = trackerRange(selected);
  if (canLogHabit(selected, today)) {
    const yesterdayRange = trackerRange(addDaysIso(today, -1));
    if (yesterdayRange.from < range.from) range.from = yesterdayRange.from;
    if (today > range.to) range.to = today;
  }
  return range;
}

export function habitTotal(period: "day" | "week" | "month", date: string, entries: { date: string; amount: string }[]) {
  const next = nextMondayIso(date);
  const monday = addDaysIso(next, -7);
  let total = 0;
  for (const entry of entries) {
    const included = period === "day" ? entry.date === date
      : period === "week" ? entry.date >= monday && entry.date < next
      : entry.date.slice(0, 7) === date.slice(0, 7);
    if (included) total += Math.round(Number(entry.amount) * 1000);
  }
  return total / 1000;
}
