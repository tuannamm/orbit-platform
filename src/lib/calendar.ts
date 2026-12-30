import { and, between, eq, isNull, sql } from "drizzle-orm";
import { taskColumns } from "./projects.ts";
import { db } from "../db/index.ts";
import { events, tasks, type Task, type EventRow } from "../db/schema.ts";
import { getEventDates } from "./event-dates.ts";
import { eventOverlapsRange, normalizeEvent, normalizeTask } from "./day.ts";
import { diffDays, expandEventOccurrences, formatMinutesOfDay, timeToMinutes } from "./schedule.ts";
import { parseRequiredDate, TIME_ZONE, ValidationError } from "./tasks.ts";

export type CalendarItem = {
  id: string; title: string; date: string;
  startTime: string | null; endTime: string | null; endsNextDay: boolean;
  leaveTime: string | null; leavesPreviousDay: boolean;
  durationMinutes: number | null; done: boolean; categoryId: string | null;
  repeatsWeekly: boolean; location: string;
} & ({ kind: "task"; task: Task } | { kind: "event"; event: EventRow });

function item(date: string, row: Task | EventRow, done = false): CalendarItem {
  const { id, title, durationMinutes, categoryId, travelMinutes } = row;
  const startTime = "plannedDate" in row && row.plannedDate !== date ? null : row.startTime;
  const start = startTime ? timeToMinutes(startTime) : null;
  const end = start !== null && durationMinutes ? formatMinutesOfDay(start + durationMinutes) : null;
  const leave = start !== null && travelMinutes ? formatMinutesOfDay(start - travelMinutes) : null;
  return {
    id, date, title, categoryId, startTime, durationMinutes,
    endTime: end?.time ?? null, endsNextDay: end?.dayOffset === 1,
    leaveTime: leave?.time ?? null, leavesPreviousDay: leave?.dayOffset === -1,
    ...("completedAt" in row
      ? { kind: "task" as const, task: row, done: !!row.completedAt, location: "", repeatsWeekly: false }
      : { kind: "event" as const, event: row, done, location: row.location, repeatsWeekly: row.repeatsWeekly }),
  };
}

export async function getRange(userId: string, from: string, to: string): Promise<CalendarItem[]> {
  const span = diffDays(parseRequiredDate(from), parseRequiredDate(to));
  if (span < 0 || span >= 42) throw new ValidationError("dateRange");
  const displayDate = sql<string>`coalesce((${tasks.completedAt} at time zone ${TIME_ZONE})::date, ${tasks.plannedDate})`;
  const [taskRows, eventRows] = await Promise.all([
    db.select({ task: taskColumns, date: displayDate }).from(tasks)
      .where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt), between(displayDate, from, to))),
    db.select().from(events).where(eventOverlapsRange(userId, from, to)),
  ]);
  const [cancelled, completed] = await getEventDates(eventRows, from, to);
  const items = taskRows.map(({ date, task }) => item(date, normalizeTask(task)));
  for (const raw of eventRows) {
    const event = normalizeEvent(raw);
    for (const date of expandEventOccurrences(event, from, to, cancelled.get(event.id))) {
      items.push(item(date, event, completed.get(event.id)?.has(date)));
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) ||
    (a.startTime ?? "24:00").localeCompare(b.startTime ?? "24:00") || a.id.localeCompare(b.id));
}
