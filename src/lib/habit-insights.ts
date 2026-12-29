import type { habits } from "../db/schema.ts";
import { isHabitDue, yesNoStatus } from "./habit-schedule.ts";
import { addDaysIso, nextMondayIso, shiftMonthKey } from "./ui-dates.ts";

type Goal = Pick<typeof habits.$inferSelect, "direction" | "period" | "target" | "startDate" | "frequency" | "days" | "intervalDays">;
type Day = { date: string; amount: string };
type Review = { date: string; zeroIds: string[]; habitIds: string[] };
type Period = { date: string; total: number; tracked: number; due: number; skipped: number; closed: number; target: number; limit: boolean };

export function insightsStart(today: string) {
  return shiftMonthKey(today.slice(0, 7), -11) + "-01";
}

export function habitInsights(habit: Goal & { id: string }, today: string, entries: Day[], reviews: Review[],
  history: (Goal & { until: string })[] = []) {
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(e.date, (totals.get(e.date) ?? 0) + Math.round(Number(e.amount) * 1000));
  const zeros = new Set<string>();
  const closed = new Set<string>();
  for (const review of reviews) {
    if (review.habitIds.includes(habit.id)) closed.add(review.date);
    if (review.zeroIds.includes(habit.id)) { zeros.add(review.date); totals.set(review.date, 0); }
  }
  const first = insightsStart(today);
  const heatStart = addDaysIso(nextMondayIso(today), -84);
  const days = [];
  const periods = new Map<string, Period>();
  let version = 0;
  for (let date = first; date <= today; date = addDaysIso(date, 1)) {
    while (history[version]?.until <= date) version++;
    const goal = history[version] ?? habit;
    const amount = totals.get(date);
    const due = isHabitDue(goal, date) || amount !== undefined;
    const skip = amount === 0 && !zeros.has(date);
    if (date >= heatStart) days.push({
      date, amount: amount === undefined ? null : amount / 1000, skip, due,
      result: yesNoStatus(goal.direction, amount ?? 0, skip, zeros.has(date)),
    } as const);
    // Streaks cannot mix day, week and month units.
    if (goal.period !== habit.period) {
      periods.clear();
      continue;
    }
    const key = goal.period === "month" ? date.slice(0, 7) + "-01"
      : goal.period === "week" ? addDaysIso(nextMondayIso(date), -7) : date;
    if (key < first) continue;
    const row = periods.get(key) ?? { date: key, total: 0, tracked: 0, due: 0, skipped: 0, closed: 0, target: 0, limit: false };
    row.target = Number(goal.target);
    row.limit = goal.direction === "limit";
    periods.set(key, row);
    if (!due) continue;
    row.due++;
    if (skip) row.skipped++;
    else if (amount !== undefined) {
      row.tracked++;
      row.total += amount;
      if (closed.has(date)) row.closed++;
    }
  }

  let current = 0, best = 0, met = 0, missed = 0;
  const rows = Array.from(periods.values()).map((p, i) => {
    const total = p.total / 1000;
    const ongoing = i === periods.size - 1;
    const complete = p.closed === p.due && (!ongoing || habit.period === "day"
      || (habit.period === "week" ? nextMondayIso(today) === addDaysIso(today, 1)
        : addDaysIso(today, 1).endsWith("-01")));
    const success = p.tracked > 0 && (p.limit ? complete && total <= p.target : total >= p.target);
    const fail = p.limit ? total > p.target : p.tracked > 0 && !success && (!ongoing || complete);
    if (success) {
      met++;
      current++;
      best = Math.max(best, current);
    } else if (fail || (!ongoing && p.due > p.skipped)) {
      current = 0;
      if (fail) missed++;
    }
    return { date: p.date, total: p.tracked ? total : null, target: p.target, success, fail };
  });
  return { current, best, met, missed, days, bars: rows.slice(-7) };
}
