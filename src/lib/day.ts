import { getEventDates } from "./event-dates.ts";
import { initialVideos } from "./task-videos.ts";
import { assignment, courseForTask, taskColumns } from "./projects.ts";
import { changedTemplateFields, enableSeries, stopSeries, type SeriesApply, type SeriesStopUndo } from "./series.ts";
import { urgencyOverride } from "./matrix.ts";
import { checkCategory } from "./categories.ts";
import { runReminderAction } from "./reminders.ts";
import { PURGING_TASK_SENTINEL, purgeExpiredFilesAndTasks } from "./files.ts";
import type { StorageClient } from "./storage.ts";
import { and, asc, between, eq, gt, gte, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { type EventRow, type Task, eventCancellations, eventCompletions, events, taskSeries, tasks } from "../db/schema.ts";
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
} from "./tasks.ts";

const PURGE_AFTER_MS = 24 * 60 * 60 * 1000;

export function normalizeTask(row: Task): Task {
  return row.startTime === null ? row : { ...row, startTime: normalizeTime(row.startTime) };
}

export function normalizeEvent(row: EventRow): EventRow {
  return { ...row, startTime: normalizeTime(row.startTime) };
}

function ownTask(id: string, userId: string) {
  return and(eq(tasks.id, id), eq(tasks.userId, userId), isNull(tasks.deletedAt));
}

async function taskExists(tx: Tx, id: string, userId: string) {
  const [row] = await tx.select({ id: tasks.id }).from(tasks).where(ownTask(id, userId));
  return !!row;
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

export function eventOverlapsRange(userId: string, rangeStart: string, rangeEnd: string) {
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
      .select(taskColumns)
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          isNull(tasks.deletedAt),
          or(
            and(isNull(tasks.completedAt), or(...openConditions)),
            sql`(${tasks.completedAt} at time zone ${TIME_ZONE})::date = ${targetDate}`,
            // Finished on another day: the task still counts on the day it was planned for.
            and(isNotNull(tasks.completedAt), sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate}) = ${targetDate}`),
          ),
        ),
      )
      .orderBy(asc(sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate})`), asc(tasks.createdAt)),
    db.select().from(events).where(eventOverlapsRange(userId, windowStart, windowEnd)),
  ]);

  const [cancellations, completedEvents] = await getEventDates(eventRows, windowStart, windowEnd);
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
      entries.push({ kind: "event", event, date: occurrenceDate, done: completedEvents.get(event.id)?.has(occurrenceDate) ?? false });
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

  const [cancellations, completedEvents] = await getEventDates(eventRows, gridStart, gridEnd);
  for (const event of eventRows) {
    const cancelledDates = cancellations.get(event.id);
    for (const occurrenceDate of expandEventOccurrences(event, gridStart, gridEnd, cancelledDates)) {
      if (!completedEvents.get(event.id)?.has(occurrenceDate)) counts[occurrenceDate] += 1;
    }
  }

  return counts;
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function purgeOldDeleted(tx: DbTx, userId: string, at: Date) {
  const cutoff = new Date(at.getTime() - PURGE_AFTER_MS);
  // Keep tasks that still have file rows until storage objects are deleted first.
  await tx.delete(tasks).where(and(eq(tasks.userId, userId), isNotNull(tasks.deletedAt), lt(tasks.deletedAt, cutoff), sql`not exists (select 1 from task_files f where f.task_id = ${tasks.id})`));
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
  storage?: StorageClient;
}) {
  const now = deps.now ?? (() => new Date());

  return {
    addTask(form: FormData): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseAddTaskForm(form),
        getUser: deps.getUser,
        mutate: async (user, input) => {
          const videos = await initialVideos(form.get("videoLinks"));
          if (input.videoSeconds && videos.length) throw new ValidationError("invalidVideoLinks");
          return accountWrite(user.id, async tx => {
            const { repeatsWeekly, ...taskInput } = input;
            await checkCategory(tx, user.id, taskInput.categoryId);
            const values = { userId: user.id, ...taskInput, videos,
              ...(taskInput.important == null && taskInput.urgent !== undefined && { urgent: urgencyOverride(taskInput.urgent, taskInput.dueDate, localDate(now())) }),
              ...await assignment(tx, user.id, taskInput) };
            let taskRow: Task | undefined;
            if (!taskInput.id) {
              const [row] = await tx.insert(tasks).values(values).returning();
              taskRow = row;
            } else {
              const inserted = await tx
                .insert(tasks)
                .values(values)
                .onConflictDoNothing({ target: tasks.id })
                .returning();
              if (inserted.length > 0) {
                taskRow = inserted[0];
              } else {
                // Includes soft-deleted rows owned by this user so retries stay idempotent without restoring.
                const [existing] = await tx
                  .select({ id: tasks.id })
                  .from(tasks)
                  .where(and(eq(tasks.id, taskInput.id), eq(tasks.userId, user.id)));
                if (existing) return { kind: "task", id: existing.id };
                throw new Error("Duplicate id");
              }
            }
            if (repeatsWeekly) {
              const { createdIds } = await enableSeries(tx, user.id, taskRow, {
                ...values,
                title: taskRow.title,
                notes: taskRow.notes,
                plannedDate: taskRow.plannedDate,
                dueDate: taskRow.dueDate,
                startTime: taskRow.startTime,
                durationMinutes: taskRow.durationMinutes,
                travelMinutes: taskRow.travelMinutes,
                remindMinutes: taskRow.remindMinutes,
                important: taskRow.important,
                urgent: taskRow.urgent,
                categoryId: taskRow.categoryId,
                projectId: taskRow.projectId,
                stageId: taskRow.stageId,
                projectPosition: taskRow.projectPosition,
              }, localDate(now()));
              return { kind: "tasks", ids: [taskRow.id, ...createdIds] };
            }
            return { kind: "task", id: taskRow.id };
          });
        },
        onSuccess: deps.revalidate,
        onError: logError("addTask"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
      });
    },

    updateTask(id: string, form: FormData): Promise<ActionResult & { seriesApply?: SeriesApply; seriesStopUndo?: SeriesStopUndo }> {
      return runReminderAction<
        { id: string; patch: ReturnType<typeof parseUpdateTaskForm> },
        { seriesApply?: SeriesApply; seriesStopUndo?: SeriesStopUndo }
      >({
        now,
        parse: () => ({ id: parseTaskId(id), patch: parseUpdateTaskForm(form) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          accountWrite(user.id, async (tx) => {
            const { repeatsWeekly, ...fieldPatch } = input.patch;
            await checkCategory(tx, user.id, fieldPatch.categoryId);
            const [existing] = await tx
              .select()
              .from(tasks)
              .where(ownTask(input.id, user.id));
            if (!existing) return false;
            if (existing.videoSeconds && repeatsWeekly) throw new ValidationError("videoDuration");
            const assigned = await assignment(tx, user.id, fieldPatch, existing);
            const [activeSeries] = existing.seriesId
              ? await tx
                  .select()
                  .from(taskSeries)
                  .where(and(eq(taskSeries.id, existing.seriesId), eq(taskSeries.userId, user.id), isNull(taskSeries.stoppedAt)))
                  .for("update")
              : [];
            const next = { ...mergeTaskUpdate(existing, fieldPatch, localDate(now())), ...assigned };
            const updateSet = fieldPatch.categoryId === undefined ? next : { ...next, categoryUndoId: null };
            const fullNext = {
              ...next,
              categoryId: next.categoryId !== undefined ? next.categoryId : existing.categoryId,
              projectId: next.projectId !== undefined ? next.projectId : existing.projectId,
              stageId: next.stageId !== undefined ? next.stageId : existing.stageId,
              important: next.important !== undefined ? next.important : existing.important,
              urgent: next.urgent !== undefined ? next.urgent : existing.urgent,
            };
            const changed = existing.plannedDate !== next.plannedDate ||
              existing.startTime?.slice(0, 5) !== next.startTime?.slice(0, 5) ||
              existing.travelMinutes !== next.travelMinutes || existing.remindMinutes !== next.remindMinutes;

            if (repeatsWeekly === true && !activeSeries) {
              const { createdIds } = await enableSeries(tx, user.id, existing, fullNext, localDate(now()));
              return { kind: "tasks" as const, ids: [existing.id, ...createdIds] };
            }
            if (repeatsWeekly === false && activeSeries) {
              const { undo } = await stopSeries(tx, user.id, activeSeries, existing, updateSet, now());
              return {
                target: changed ? { kind: "task" as const, id: input.id } : true,
                extra: { seriesStopUndo: undo },
              };
            }
            if (repeatsWeekly === true && activeSeries && fullNext.plannedDate === null) {
              throw new ValidationError("repeatPlannedDateRequired");
            }

            const updated = await tx
              .update(tasks)
              .set(updateSet)
              .where(ownTask(input.id, user.id))
              .returning({ id: tasks.id });
            if (!updated.length) return false;
            const target = changed ? { kind: "task" as const, id: input.id } : true;
            if (activeSeries) {
              const fields = changedTemplateFields(existing, fullNext);
              if (fields.length > 0) {
                return { target, extra: { seriesApply: { taskId: existing.id, seriesId: activeSeries.id, fields } } };
              }
            }
            return target;
          }),
        onSuccess: deps.revalidate,
        onError: logError("updateTask"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
      });
    },

    deleteTask(id: string, courseId?: string): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseTaskId(id),
        getUser: deps.getUser,
        mutate: async (user, taskId) => {
          const at = now();
          const result = await accountWrite(user.id, async (tx) => {
            const course = await courseForTask(tx, user.id, taskId);
            if (courseId !== undefined && courseId !== course) throw new ValidationError("taskReload");
            if (course && !courseId) {
              const removed = await tx.update(tasks).set({ plannedDate: null, startTime: null })
                .where(and(ownTask(taskId, user.id), isNotNull(tasks.plannedDate))).returning({ id: tasks.id });
              return { affected: removed.length > 0, purged: false };
            }
            const deleted = await tx
              .update(tasks)
              .set({ deletedAt: at })
              .where(ownTask(taskId, user.id))
              .returning({ id: tasks.id });
            if (deleted.length === 0) {
              const [existing] = await tx.select({ id: tasks.id }).from(tasks).where(ownDeletedTask(taskId, user.id));
              return { affected: Boolean(existing), purged: false };
            }
            await purgeOldDeleted(tx, user.id, at);
            return { affected: true, purged: true };
          });
          if (result.purged) {
            await purgeExpiredFilesAndTasks({ userId: user.id, now: at, storage: deps.storage }).catch(logError("purgeFiles"));
          }
          return result.affected;
        },
        onSuccess: deps.revalidate,
        onError: logError("deleteTask"),
        fallbackError: ACTION_ERROR.delete,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    restoreTask(id: string): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseTaskId(id),
        getUser: deps.getUser,
        mutate: async (user, taskId) => accountWrite(user.id, async tx => {
          const restored = await tx
            .update(tasks)
            .set({ deletedAt: null })
            .where(and(ownDeletedTask(taskId, user.id), gt(tasks.deletedAt, PURGING_TASK_SENTINEL)))
            .returning({ id: tasks.id });
          return restored.length > 0 && { kind: "task", id: taskId };
        }),
        onSuccess: deps.revalidate,
        onError: logError("restoreTask"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    setTaskDone(id: string, done: boolean): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => ({ id: parseTaskId(id), done: parseDone(done) }),
        getUser: deps.getUser,
        mutate: async (user, input) => accountWrite(user.id, async tx => {
          const updated = await tx
            .update(tasks)
            .set({
              completedAt: input.done ? sql`coalesce(${tasks.completedAt}, ${now().toISOString()}::timestamptz)` : null,
            })
            .where(and(ownTask(input.id, user.id), input.done ? undefined : isNotNull(tasks.completedAt)))
            .returning({ id: tasks.id });
          if (!updated.length) return taskExists(tx, input.id, user.id);
          return input.done || { kind: "task", id: input.id };
        }),
        onSuccess: deps.revalidate,
        onError: logError("setTaskDone"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    planToday(id: string): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseTaskId(id),
        getUser: deps.getUser,
        mutate: async (user, taskId) => accountWrite(user.id, async tx => {
          const today = localDate(now());
          const updated = await tx
            .update(tasks)
            .set({ plannedDate: today })
            .where(and(ownTask(taskId, user.id), sql`${tasks.plannedDate} is distinct from ${today}::date`))
            .returning({ id: tasks.id });
          if (!updated.length) return taskExists(tx, taskId, user.id);
          return { kind: "task", id: taskId };
        }),
        onSuccess: deps.revalidate,
        onError: logError("planToday"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
      });
    },

    addEvent(form: FormData): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseAddEventForm(form),
        getUser: deps.getUser,
        mutate: async (user, input) => accountWrite(user.id, async tx => {
          await checkCategory(tx, user.id, input.categoryId);
          if (!input.id) {
            const [row] = await tx.insert(events).values({ userId: user.id, ...input }).returning({ id: events.id });
            return { kind: "event", id: row.id };
          }
          const inserted = await tx
            .insert(events)
            .values({ userId: user.id, ...input })
            .onConflictDoNothing({ target: events.id })
            .returning({ id: events.id });
          if (inserted.length > 0) return { kind: "event", id: inserted[0].id };
          const [existing] = await tx
            .select({ id: events.id })
            .from(events)
            .where(and(eq(events.id, input.id), eq(events.userId, user.id)));
          if (existing) return { kind: "event", id: existing.id };
          throw new Error("Duplicate id");
        }),
        onSuccess: deps.revalidate,
        onError: logError("addEvent"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
      });
    },

    updateEvent(id: string, form: FormData): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => ({ id: parseEventId(id), patch: parseUpdateEventForm(form) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          accountWrite(user.id, async (tx) => {
            await checkCategory(tx, user.id, input.patch.categoryId);
            const [existing] = await tx
              .select()
              .from(events)
              .where(ownEvent(input.id, user.id))
              .for("update");
            if (!existing) return false;
            const next = mergeEventUpdate(existing, input.patch);
            const updated = await tx
              .update(events)
              .set(input.patch.categoryId === undefined ? next : { ...next, categoryUndoId: null })
              .where(ownEvent(input.id, user.id))
              .returning({ id: events.id });
            if (!updated.length) return false;
            if (!existing.repeatsWeekly && !next.repeatsWeekly && existing.date !== next.date) {
              const moved = await tx.delete(eventCompletions)
                .where(and(eq(eventCompletions.eventId, input.id), eq(eventCompletions.date, existing.date))).returning();
              if (moved.length) await tx.insert(eventCompletions).values({ eventId: input.id, date: next.date }).onConflictDoNothing();
            }
            const changed = existing.date !== next.date || existing.repeatsWeekly !== next.repeatsWeekly || existing.repeatUntil !== next.repeatUntil ||
              existing.startTime?.slice(0, 5) !== next.startTime?.slice(0, 5) ||
              existing.travelMinutes !== next.travelMinutes || existing.remindMinutes !== next.remindMinutes;
            return changed ? { kind: "event" as const, id: input.id } : true;
          }),
        onSuccess: deps.revalidate,
        onError: logError("updateEvent"),
        fallbackError: ACTION_ERROR.save,
        sessionError: ACTION_ERROR.sessionExpiredWithDraft,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    deleteEvent(id: string): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseEventId(id),
        getUser: deps.getUser,
        mutate: async (user, eventId) => {
          const at = now();
          const result = await accountWrite(user.id, async (tx) => {
            const deleted = await tx
              .update(events)
              .set({ deletedAt: at })
              .where(ownEvent(eventId, user.id))
              .returning({ id: events.id });
            if (deleted.length === 0) {
              const [existing] = await tx.select({ id: events.id }).from(events).where(ownDeletedEvent(eventId, user.id));
              return { affected: Boolean(existing), purged: false };
            }
            await purgeOldDeleted(tx, user.id, at);
            return { affected: true, purged: true };
          });
          if (result.purged) {
            await purgeExpiredFilesAndTasks({ userId: user.id, now: at, storage: deps.storage }).catch(logError("purgeFiles"));
          }
          return result.affected;
        },
        onSuccess: deps.revalidate,
        onError: logError("deleteEvent"),
        fallbackError: ACTION_ERROR.delete,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    restoreEvent(id: string): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => parseEventId(id),
        getUser: deps.getUser,
        mutate: async (user, eventId) => accountWrite(user.id, async tx => {
          const restored = await tx
            .update(events)
            .set({ deletedAt: null })
            .where(ownDeletedEvent(eventId, user.id))
            .returning({ id: events.id });
          return restored.length > 0 && { kind: "event", id: eventId };
        }),
        onSuccess: deps.revalidate,
        onError: logError("restoreEvent"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    setEventDone(id: string, date: string, done: boolean): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => ({ id: parseEventId(id), date: parseRequiredDate(date), done: parseDone(done) }),
        getUser: deps.getUser,
        mutate: async (user, input) => accountWrite(user.id, async tx => {
          const [event] = await tx.select().from(events).where(ownEvent(input.id, user.id)).for("update");
          if (!event) return false;
          const [cancelled] = await tx.select().from(eventCancellations)
            .where(and(eq(eventCancellations.eventId, event.id), eq(eventCancellations.date, input.date)));
          if (cancelled || !occursOnDate(event, input.date)) throw new ValidationError("occurrenceInvalid");
          if (input.done) {
            await tx.insert(eventCompletions).values({ eventId: event.id, date: input.date }).onConflictDoNothing();
            return true;
          }
          const restored = await tx.delete(eventCompletions)
            .where(and(eq(eventCompletions.eventId, event.id), eq(eventCompletions.date, input.date))).returning();
          return restored.length ? { kind: "event" as const, id: event.id, date: input.date } : true;
        }),
        onSuccess: deps.revalidate,
        onError: logError("setEventDone"),
        fallbackError: ACTION_ERROR.update,
        sessionError: ACTION_ERROR.sessionExpired,
        notFoundError: ACTION_ERROR.eventNotFound,
      });
    },

    cancelOccurrence(id: string, date: string): Promise<ActionResult> {
      return runReminderAction({
        now,
        parse: () => ({ id: parseEventId(id), date: parseRequiredDate(date) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          accountWrite(user.id, async (tx) => {
            const [event] = await tx
              .select()
              .from(events)
              .where(ownEvent(input.id, user.id))
              .for("update");
            if (!event) return false;
            if (!event.repeatsWeekly) {
              throw new ValidationError("cancelRequiresWeekly");
            }
            if (!occursOnDate(event, input.date)) {
              throw new ValidationError("occurrenceInvalid");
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
      return runReminderAction({
        now,
        parse: () => ({ id: parseEventId(id), date: parseRequiredDate(date) }),
        getUser: deps.getUser,
        mutate: async (user, input) =>
          accountWrite(user.id, async (tx) => {
            const [event] = await tx
              .select({ id: events.id })
              .from(events)
              .where(ownEvent(input.id, user.id));
            if (!event) return false;
            const deleted = await tx
              .delete(eventCancellations)
              .where(and(eq(eventCancellations.eventId, event.id), eq(eventCancellations.date, input.date)))
              .returning({ date: eventCancellations.date });
            return deleted.length > 0 && { kind: "event" as const, id: input.id, date: input.date };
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
