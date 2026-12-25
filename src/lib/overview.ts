import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { tasks, type Task } from "../db/schema.ts";
import { getRange, type CalendarItem } from "./calendar.ts";
import { getDay } from "./day.ts";
import { addDays, timeToMinutes, vietnamInstant, type Next } from "./schedule.ts";
import { localDate } from "./tasks.ts";

export type Overview = {
  today: string; next: Next | null; openToday: number; doneToday: number; overlapsToday: number;
  upcoming: CalendarItem[];
  load: { date: string; minutes: number; items: number }[];
  week: { from: string; to: string; doneTasks: number; minutesByCategory: { categoryId: string | null; minutes: number }[] };
  attention: { overdueCount: number; overdue: Task[]; oldInboxCount: number; oldInbox: Task[] };
};

export async function getOverview(userId: string, now = new Date()): Promise<Overview> {
  const today = localDate(now);
  const from = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
  const to = addDays(from, 6);
  const active = and(eq(tasks.userId, userId), isNull(tasks.deletedAt));
  const [day, items, completed, old] = await Promise.all([
    getDay(userId, today, now),
    getRange(userId, from, addDays(today, 6)),
    db.select({ categoryId: tasks.categoryId, startTime: tasks.startTime, duration: tasks.durationMinutes })
      .from(tasks).where(and(active, gte(tasks.completedAt, vietnamInstant(from, 0)),
        lt(tasks.completedAt, vietnamInstant(addDays(to, 1), 0)))),
    db.select({ task: tasks, total: sql<number>`count(*) over ()::int` }).from(tasks)
      .where(and(active, isNull(tasks.completedAt), isNull(tasks.plannedDate),
        lt(tasks.createdAt, new Date(now.getTime() - 7 * 86400000))))
      .orderBy(tasks.createdAt, tasks.id).limit(5),
  ]);

  const minutes = new Map<string | null, number>();
  function credit(id: string | null, duration: number) {
    minutes.set(id, (minutes.get(id) ?? 0) + duration);
  }
  for (const task of completed) {
    if (task.startTime && task.duration) credit(task.categoryId, task.duration);
  }
  const load = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i), minutes: 0, items: 0 }));
  const upcoming: CalendarItem[] = [];
  for (const item of items) {
    if (!item.startTime || !item.durationMinutes) continue;
    const slot = load.find(slot => slot.date === item.date);
    if (slot) {
      slot.items++;
      slot.minutes += item.durationMinutes + (item.kind === "task" ? item.task : item.event).travelMinutes;
    }
    if (item.kind === "event") {
      const ended = vietnamInstant(item.date, timeToMinutes(item.startTime) + item.durationMinutes) <= now;
      if (item.date <= to && ended) credit(item.categoryId, item.durationMinutes);
      if (slot && !ended && upcoming.length < 10) upcoming.push(item);
    }
  }
  return {
    today, next: day.next, load, upcoming,
    openToday: day.untimed.length + day.timed.filter(item => item.kind === "task" && !item.done).length,
    doneToday: day.completed.length + day.timed.filter(item => item.done).length,
    overlapsToday: day.timed.filter(item => item.overlaps.length).length,
    week: { from, to, doneTasks: completed.length,
      minutesByCategory: Array.from(minutes, ([categoryId, minutes]) => ({ categoryId, minutes })) },
    attention: {
      overdueCount: day.overdue.length, overdue: day.overdue.slice(0, 5),
      oldInboxCount: old[0]?.total ?? 0, oldInbox: old.map(row => row.task),
    },
  };
}
