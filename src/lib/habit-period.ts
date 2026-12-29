import { addDaysIso, nextMondayIso, shiftMonthKey } from "./ui-dates.ts";
import { isHabitDue } from "./habit-schedule.ts";
import type { habits } from "../db/schema.ts";

export type Period = "week" | "month";

export function periodRange(date: string, period: Period) {
  const next = period === "week" ? nextMondayIso(date) : shiftMonthKey(date.slice(0, 7), 1) + "-01";
  const start = period === "week" ? addDaysIso(next, -7) : date.slice(0, 7) + "-01";
  return { start, end: addDaysIso(next, -1), next };
}

type Goal = Pick<typeof habits.$inferSelect, "period" | "target" | "direction" | "startDate" | "frequency" | "days" | "intervalDays">;
type Review = { date: string; habitIds: string[]; zeroIds: string[] };
export function habitDays(habit: Goal & { id: string; pausedAt: Date | null; archivedAt: Date | null },
  entries: { date: string; amount: string }[], reviews: Review[], history: (Goal & { until: string })[],
  from: string, to: string, today: string) {
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(e.date, (totals.get(e.date) ?? 0) + Math.round(Number(e.amount) * 1000));
  const closed = new Map(reviews.map(r => [r.date, r]));
  const days = [];
  for (let date = from; date <= to && date <= today; date = addDaysIso(date, 1)) {
    const goal = history.find(g => g.until > date) ?? habit;
    const review = closed.get(date);
    const zero = review?.zeroIds.includes(habit.id);
    const sum = totals.get(date);
    if (sum === undefined && !zero && (review ? !review.habitIds.includes(habit.id)
      : habit.archivedAt || habit.pausedAt || !isHabitDue(goal, date))) continue;
    const amount = zero ? 0 : sum ? sum / 1000 : null;
    const limit = goal.direction === "limit";
    const target = Number(goal.target);
    const status = sum === 0 ? "skipped" : amount === null ? "missing" : goal.period !== "day" ? "logged"
      : limit ? amount > target ? "missed" : review ? "met" : "logged"
      : amount >= target ? "met" : date < today || review ? "missed" : "logged";
    days.push({ date, amount, status, target, limit, period: goal.period, closed: !!review } as const);
  }
  return days;
}

export function summarizePeriod(days: ReturnType<typeof habitDays>, period: Period, date: string, today: string) {
  const { start, end } = periodRange(date, period);
  const rows = days.filter(d => d.date >= start && d.date <= end);
  const total = rows.reduce((sum, d) => sum + Math.round((d.amount ?? 0) * 1000), 0) / 1000;
  const logged = rows.filter(d => d.amount !== null).length;
  const skipped = rows.filter(d => d.status === "skipped").length;
  const met = rows.filter(d => d.status === "met").length;
  const missed = rows.filter(d => d.status === "missed").length;
  const last = rows.at(-1);
  const goal = last?.period === period && rows.every(d => d.period === period) ? last : null;
  const finished = end < today || (end === today && rows.every(d => d.closed));
  const status = !logged || !goal ? null : goal.limit
    ? total > goal.target ? "exceeded" : finished && rows.every(d => d.closed && d.amount !== null) ? "within" : null
    : total >= goal.target ? "met" : finished ? "missed" : null;
  return { total, logged, skipped, met, missed, due: rows.length, goal, status } as const;
}
