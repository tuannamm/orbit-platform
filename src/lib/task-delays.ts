import { and, between, eq, isNull } from "drizzle-orm";
import { db } from "../db/index.ts";
import { taskMoves, tasks } from "../db/schema.ts";
import { addDays } from "./schedule.ts";
import type { CalendarItem } from "./calendar.ts";

// Migration 0022 began recording moves on this date in Vietnam.
export const moveTrackingStart = "2026-12-29";

export function getDelayMoves(userId: string, from: string, to: string) {
  return db.select({ id: tasks.id, title: tasks.title, fromDate: taskMoves.fromDate,
    toDate: taskMoves.toDate, movedOn: taskMoves.movedOn })
    .from(taskMoves).innerJoin(tasks, eq(tasks.id, taskMoves.taskId))
    .where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt),
      between(taskMoves.fromDate, addDays(from, -7), to)))
    .orderBy(taskMoves.fromDate, taskMoves.toDate);
}

type Move = Awaited<ReturnType<typeof getDelayMoves>>[number];

export function delaySummary(from: string, to: string, items: CalendarItem[], moves: Move[]) {
  const delays = moves.filter(m => m.movedOn >= m.fromDate);
  const previous = delays.filter(m => m.fromDate < from);
  const current = delays.filter(m => m.fromDate >= from);
  const distinct = (rows: Move[]) => new Set(rows.map(m => m.id)).size;
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(from, i), count: 0 }));
  const grouped = new Map<string, { id: string; title: string; history: Move[] }>();
  // Include tasks moved out of this week once, even if Calendar now shows them elsewhere.
  const base = new Set(items.filter(item => item.kind === "task").map(item => item.id));
  for (const move of current) {
    base.add(move.id);
    const task = grouped.get(move.id) ?? { id: move.id, title: move.title, history: [] };
    task.history.push(move);
    grouped.set(move.id, task);
    days.find(day => day.date === move.fromDate)!.count++;
  }
  const nextEnd = addDays(to, 7);
  return {
    carried: distinct(moves.filter(m => m.fromDate < from && m.toDate >= from && m.toDate <= to)),
    forwarded: distinct(moves.filter(m => m.fromDate >= from && m.toDate > to && m.toDate <= nextEnd)),
    delayed: grouped.size, occurrences: current.length, base: base.size, days,
    ranked: [...grouped.values()].sort((a, b) => b.history.length - a.history.length),
    previous: { delayed: distinct(previous), occurrences: previous.length },
  };
}
