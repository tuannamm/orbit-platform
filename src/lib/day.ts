import { and, asc, between, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { type EventRow, type Task, eventCancellations, events, tasks } from "../db/schema.ts";
import {
  type DayData,
  type TimedEntry,
  addDays,
  buildDaySchedule,
  expandEventOccurrences,
  monthGridDates,
  normalizeTime,
  occursOnDate,
} from "./schedule.ts";
import {
  ACTION_ERROR,
  type ActionResult,
  TIME_ZONE,
  ValidationError,
  formatLogError,
  localDate,
  mergeEventUpdate,
  mergeTaskUpdate,
  parseAddEventForm,
  parseAddTaskForm,
  parseDone,
  parseEventId,
  parseMonth,
  parseRequiredDate,
  parseTaskId,
  parseUpdateEventForm,
  parseUpdateTaskForm,
  runDataAction,
  runTaskAction,
} from "./tasks.ts";

const PURGE_AFTER_MS = 24 * 60 * 60 * 1000;

function normalizeTask(row: Task): Task {
  return row.startTime === null ? row : { ...row, startTime: normalizeTime(row.startTime) };
}

function normalizeEvent(row: EventRow): EventRow {
  return { ...row, startTime: normalizeTime(row.startTime) };
}

function ownTask(id: string, userId: string) {
  return and(eq(tasks.id, id), eq(tasks.userId, userId), isNull(tasks.deletedAt));
}

function ownDeletedTask(id: string, userId: string) {
  return and(eq(tasks.id, id), eq(tasks.userId, userId), isNotNull(tasks.deletedAt));
}

function ownEvent(id: string, userId: string) {
  return and(eq(events.id, id), eq(events.userId, userId), isNull(events.deletedAt));
}

function ownDeletedEvent(id: string, userId: string) {
  return and(eq(events.id, id), eq(events.userId, userId), isNotNull(events.deletedAt));
}

function eventOverlapsRange(userId: string, rangeStart: string, rangeEnd: string) {
  return and(
    eq(events.userId, userId),
    isNull(events.deletedAt),
    or(
      and(eq(events.repeatsWeekly, false), between(events.date, rangeStart, rangeEnd)),
      and(
        eq(events.repeatsWeekly, true),
        lte(events.date, rangeEnd),
        or(isNull(events.repeatUntil), gte(events.repeatUntil, rangeStart)),
      ),
    ),
  );
}

async function cancellationsByEvent(
  eventRows: EventRow[],
  rangeStart: string,
  rangeEnd: string,
): Promise<Map<string, Set<string>>> {
  const repeatingIds = eventRows.filter((row) => row.repeatsWeekly).map((row) => row.id);
  const map = new Map<string, Set<string>>();
  if (repeatingIds.length === 0) return map;
  const rows = await db
    .select()
    .from(eventCancellations)
    .where(
      and(
        inArray(eventCancellations.eventId, repeatingIds),
        between(eventCancellations.date, rangeStart, rangeEnd),
      ),
    );
  for (const row of rows) {
    let set = map.get(row.eventId);
    if (!set) {
      set = new Set<string>();
      map.set(row.eventId, set);
    }
    set.add(row.date);
  }
  return map;
}

export async function getDay(userId: string, date: string, now = new Date()): Promise<DayData> {
  const targetDate = parseRequiredDate(date);
  const today = localDate(now);
  const isToday = targetDate === today;
  // Two-day margin catches any item (max 24h duration / 12h travel) whose busy interval crosses into targetDate.
  const windowStart = addDays(targetDate, -2);
  const windowEnd = addDays(targetDate, 2);

  const openConditions = [
    between(tasks.plannedDate, windowStart, windowEnd),
    and(isNull(tasks.plannedDate), eq(tasks.dueDate, targetDate)),
  ];
  if (isToday) {
    openConditions.push(sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate}) < ${today}`);
  }

  const [taskRows, eventRows] = await Promise.all([
    db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          isNull(tasks.deletedAt),
          or(
            and(isNull(tasks.completedAt), or(...openConditions)),
            sql`(${tasks.completedAt} at time zone ${TIME_ZONE})::date = ${targetDate}`,
          ),
        ),
      )
      .orderBy(asc(sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate})`), asc(tasks.createdAt)),
    db.select().from(events).where(eventOverlapsRange(userId, windowStart, windowEnd)),
  ]);

  const cancellations = await cancellationsByEvent(eventRows, windowStart, windowEnd);
  const entries: TimedEntry[] = [];
  const untimed: Task[] = [];
  const overdue: Task[] = [];
  const completed: Task[] = [];

  for (const raw of taskRows) {
    const task = normalizeTask(raw);
    if (task.completedAt !== null) {
      if (task.plannedDate === targetDate && task.startTime !== null) {
        entries.push({ kind: "task", task, date: targetDate, done: true });
      } else {
        completed.push(task);
      }
      continue;
    }

    const effectiveDay = task.plannedDate ?? task.dueDate;
    if (isToday && effectiveDay !== null && effectiveDay < today) {
      overdue.push(task);
    }

    if (task.plannedDate !== null && task.startTime !== null && task.durationMinutes !== null) {
      if (task.plannedDate >= windowStart && task.plannedDate <= windowEnd) {
        entries.push({ kind: "task", task, date: task.plannedDate, done: false });
      }
    } else if (task.plannedDate === targetDate || (task.plannedDate === null && task.dueDate === targetDate)) {
      untimed.push(task);
    }
  }

  for (const raw of eventRows) {
    const event = normalizeEvent(raw);
    const cancelledDates = cancellations.get(event.id);
    for (const occurrenceDate of expandEventOccurrences(event, windowStart, windowEnd, cancelledDates)) {
      entries.push({ kind: "event", event, date: occurrenceDate, done: false });
    }
  }

  const schedule = buildDaySchedule(targetDate, entries, isToday ? now : null);
  return {
    date: targetDate,
    today,
    timed: schedule.timed,
    untimed,
    overdue,
    completed,
    totals: schedule.totals,
    gaps: schedule.gaps,
    next: schedule.next,
  };
}

export async function getMonthCounts(userId: string, month: string): Promise<Record<string, number>> {
  const validMonth = parseMonth(month);
  const dates = monthGridDates(validMonth);
  const gridStart = dates[0];
  const gridEnd = dates[dates.length - 1];
  const counts: Record<string, number> = Object.fromEntries(dates.map((date) => [date, 0]));

  const [taskCounts, eventRows] = await Promise.all([
    db
      .select({
        date: tasks.plannedDate,
        count: sql<number>`count(*)::int`,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          isNull(tasks.deletedAt),
          isNull(tasks.completedAt),
          between(tasks.plannedDate, gridStart, gridEnd),
        ),
      )
      .groupBy(tasks.plannedDate),
    db.select().from(events).where(eventOverlapsRange(userId, gridStart, gridEnd)),
  ]);

  for (const row of taskCounts) {
    if (row.date !== null && row.date in counts) {
      counts[row.date] += row.count;
    }
  }

  const cancellations = await cancellationsByEvent(eventRows, gridStart, gridEnd);
  for (const event of eventRows) {
    const cancelledDates = cancellations.get(event.id);
    for (const occurrenceDate of expandEventOccurrences(event, gridStart, gridEnd, cancelledDates)) {
      counts[occurrenceDate] += 1;
    }
  }

  return counts;
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function purgeOldDeleted(tx: DbTx, userId: string, at: Date) {
  const cutoff = new Date(at.getTime() - PURGE_AFTER_MS);
  await tx.delete(tasks).where(and(eq(tasks.userId, userId), isNotNull(tasks.deletedAt), lt(tasks.deletedAt, cutoff)));
  await tx.delete(events).where(and(eq(events.userId, userId), isNotNull(events.deletedAt), lt(events.deletedAt, cutoff)));
}

function logError(action: string) {
  return (error: unknown) => {
    console.error(formatLogError(action, error));
  };
}

export function createActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());

  return {
    addTask(form: FormData): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseAddTaskForm(form),
        getUser: deps.getUser,
        mutate: async (user, input) => {
          if (!input.id) {
            await db.insert(tasks).values({ userId: user.id, ...input });
            return true;
          }
          const inserted = await db
            .insert(tasks)
            .values({ userId: user.id, ...input })
            .onConflictDoNothing({ target: tasks.id })
            .returning({ id: tasks.id });
          if (inserted.length > 0) return true;
          // Includes soft-deleted rows owned by this user so retries stay idempotent without restoring.
          const [existing] = await db
            .select({ id: tasks.id })
            .from(tasks)
            .where(and(eq(tasks.id, input.id), eq(tasks.userId, user.id)));
          if (existing) return true;
          throw new Error("Duplicate id");
        },
        onSuccess: deps.revalidate,
        onError: logError("addTask"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
      });
    },

    updateTask(id: string, form: FormData): Promise<ActionResult> {
      return runTaskAction({
        parse: () => ({ id: parseTaskId(id), patch: parseUpdateTaskForm(form) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          db.transaction(async (tx) => {
            const [existing] = await tx
              .select()
              .from(tasks)
              .where(ownTask(input.id, user.id))
              .for("update");
            if (!existing) return false;
            const next = mergeTaskUpdate(existing, input.patch);
            const updated = await tx
              .update(tasks)
              .set(next)
              .where(ownTask(input.id, user.id))
              .returning({ id: tasks.id });
            return updated.length > 0;
          }),
        onSuccess: deps.revalidate,
        onError: logError("updateTask"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
      });
    },

    deleteTask(id: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseTaskId(id),
        getUser: deps.getUser,
        mutate: async (user, taskId) =>
          db.transaction(async (tx) => {
            const at = now();
            const deleted = await tx
              .update(tasks)
              .set({ deletedAt: at })
              .where(ownTask(taskId, user.id))
              .returning({ id: tasks.id });
            if (deleted.length === 0) return false;
            await purgeOldDeleted(tx, user.id, at);
            return true;
          }),
        onSuccess: deps.revalidate,
        onError: logError("deleteTask"),
        fallbackError: ACTION_ERROR.delete,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    restoreTask(id: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseTaskId(id),
        getUser: deps.getUser,
        mutate: async (user, taskId) => {
          const restored = await db
            .update(tasks)
            .set({ deletedAt: null })
            .where(ownDeletedTask(taskId, user.id))
            .returning({ id: tasks.id });
          return restored.length > 0;
        },
        onSuccess: deps.revalidate,
        onError: logError("restoreTask"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    setTaskDone(id: string, done: boolean): Promise<ActionResult> {
      return runTaskAction({
        parse: () => ({ id: parseTaskId(id), done: parseDone(done) }),
        getUser: deps.getUser,
        mutate: async (user, input) => {
          const updated = await db
            .update(tasks)
            .set({
              completedAt: input.done ? sql`coalesce(${tasks.completedAt}, ${now().toISOString()}::timestamptz)` : null,
            })
            .where(ownTask(input.id, user.id))
            .returning({ id: tasks.id });
          return updated.length > 0;
        },
        onSuccess: deps.revalidate,
        onError: logError("setTaskDone"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    planToday(id: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseTaskId(id),
        getUser: deps.getUser,
        mutate: async (user, taskId) => {
          const updated = await db
            .update(tasks)
            .set({ plannedDate: localDate(now()) })
            .where(ownTask(taskId, user.id))
            .returning({ id: tasks.id });
          return updated.length > 0;
        },
        onSuccess: deps.revalidate,
        onError: logError("planToday"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    addEvent(form: FormData): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseAddEventForm(form),
        getUser: deps.getUser,
        mutate: async (user, input) => {
          if (!input.id) {
            await db.insert(events).values({ userId: user.id, ...input });
            return true;
          }
          const inserted = await db
            .insert(events)
            .values({ userId: user.id, ...input })
            .onConflictDoNothing({ target: events.id })
            .returning({ id: events.id });
          if (inserted.length > 0) return true;
          const [existing] = await db
            .select({ id: events.id })
            .from(events)
            .where(and(eq(events.id, input.id), eq(events.userId, user.id)));
          if (existing) return true;
          throw new Error("Duplicate id");
        },
        onSuccess: deps.revalidate,
        onError: logError("addEvent"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
      });
    },

    updateEvent(id: string, form: FormData): Promise<ActionResult> {
      return runTaskAction({
        parse: () => ({ id: parseEventId(id), patch: parseUpdateEventForm(form) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          db.transaction(async (tx) => {
            const [existing] = await tx
              .select()
              .from(events)
              .where(ownEvent(input.id, user.id))
              .for("update");
            if (!existing) return false;
            const next = mergeEventUpdate(existing, input.patch);
            const updated = await tx
              .update(events)
              .set(next)
              .where(ownEvent(input.id, user.id))
              .returning({ id: events.id });
            return updated.length > 0;
          }),
        onSuccess: deps.revalidate,
        onError: logError("updateEvent"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    deleteEvent(id: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseEventId(id),
        getUser: deps.getUser,
        mutate: async (user, eventId) =>
          db.transaction(async (tx) => {
            const at = now();
            const deleted = await tx
              .update(events)
              .set({ deletedAt: at })
              .where(ownEvent(eventId, user.id))
              .returning({ id: events.id });
            if (deleted.length === 0) return false;
            await purgeOldDeleted(tx, user.id, at);
            return true;
          }),
        onSuccess: deps.revalidate,
        onError: logError("deleteEvent"),
        fallbackError: ACTION_ERROR.delete,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    restoreEvent(id: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => parseEventId(id),
        getUser: deps.getUser,
        mutate: async (user, eventId) => {
          const restored = await db
            .update(events)
            .set({ deletedAt: null })
            .where(ownDeletedEvent(eventId, user.id))
            .returning({ id: events.id });
          return restored.length > 0;
        },
        onSuccess: deps.revalidate,
        onError: logError("restoreEvent"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    cancelOccurrence(id: string, date: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => ({ id: parseEventId(id), date: parseRequiredDate(date) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          db.transaction(async (tx) => {
            const [event] = await tx
              .select()
              .from(events)
              .where(ownEvent(input.id, user.id))
              .for("update");
            if (!event) return false;
            if (!event.repeatsWeekly) {
              throw new ValidationError("Chỉ hủy từng buổi với lịch hẹn lặp hằng tuần.");
            }
            if (!occursOnDate(event, input.date)) {
              throw new ValidationError("Ngày này không thuộc chuỗi lịch hẹn.");
            }
            await tx
              .insert(eventCancellations)
              .values({ eventId: event.id, date: input.date })
              .onConflictDoNothing();
            return true;
          }),
        onSuccess: deps.revalidate,
        onError: logError("cancelOccurrence"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    restoreOccurrence(id: string, date: string): Promise<ActionResult> {
      return runTaskAction({
        parse: () => ({ id: parseEventId(id), date: parseRequiredDate(date) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          db.transaction(async (tx) => {
            const [event] = await tx
              .select({ id: events.id })
              .from(events)
              .where(ownEvent(input.id, user.id));
            if (!event) return false;
            const deleted = await tx
              .delete(eventCancellations)
              .where(and(eq(eventCancellations.eventId, event.id), eq(eventCancellations.date, input.date)))
              .returning({ date: eventCancellations.date });
            return deleted.length > 0;
          }),
        onSuccess: deps.revalidate,
        onError: logError("restoreOccurrence"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    loadMonth(month: string): Promise<ActionResult<Record<string, number>>> {
      return runDataAction({
        parse: () => parseMonth(month),
        getUser: deps.getUser,
        run: (user, validMonth) => getMonthCounts(user.id, validMonth),
        onError: logError("loadMonth"),
        fallbackError: ACTION_ERROR.load,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },
  };
}
