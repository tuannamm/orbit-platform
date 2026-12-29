import type { habits } from "../db/schema.ts";
import { diffDays } from "./schedule.ts";
import { parseIsoDate } from "./ui-dates.ts";

type Schedule = Pick<typeof habits.$inferSelect, "startDate" | "frequency" | "days" | "intervalDays">;

export function isHabitDue(habit: Schedule, date: string) {
  if (date < habit.startDate) return false;
  switch (habit.frequency) {
    case "daily": return true;
    case "interval": return diffDays(habit.startDate, date) % habit.intervalDays === 0;
    case "weekdays": return habit.days.includes(parseIsoDate(date).dayOfWeek || 7);
    case "monthdays": return habit.days.includes(parseIsoDate(date).day);
  }
}
