import { checkCategory } from "./categories.ts";
import { runReminderAction, scheduleUser } from "./reminders.ts";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { courseForTask, projectSuggestions, taskColumns } from "./projects.ts";
import { accountWrite, db, redactFailure } from "../db/index.ts";
import { events, tasks, type Task } from "../db/schema.ts";
import { getDay } from "./day.ts";
import {
  addDays, diffDays, formatMinutesOfDay, MINUTES_PER_DAY, normalizeTime,
  timeToMinutes, vietnamInstant, type TimedItem,
} from "./schedule.ts";
import {
  ACTION_ERROR, ValidationError, localDate, localTimeMinutes, parseRequiredDate,
  parseCategoryId, parseTaskEstimate, parseRequiredTime, parseTaskId, parseTitle, runDataAction,
} from "./tasks.ts";

export type Decision = { to: "date"; date: string } | { to: "inbox" } | { to: "drop" } | { to: "done" };
export type BulkDecision = Exclude<Decision, { to: "drop" }>;
export type TaskState = {
  plannedDate: string | null;
  startTime: string | null;
  completedAt: string | null;
  deleted: boolean;
};
export type TaskUndo = { id: string; version: string; before: TaskState };
export type UrgentPreview = { startTime: string; overlapping: TimedItem[]; others: Task[]; events: TimedItem[] };
export type UrgentInput = {
  categoryId?: string | null;
  id: string;
  title: string;
  durationMinutes: number;
  displaced: { id: string; to: "tomorrow" | "inbox" }[];
};
export type UrgentUndo = { id: string; version: string; displaced: TaskUndo[] };

export function reviewDay(now = new Date()) {
  return localDate(new Date(now.getTime() - 3 * 3600000));
}

function open(userId: string) {
  return and(eq(tasks.userId, userId), isNull(tasks.deletedAt), isNull(tasks.completedAt));
}

export async function getReview(userId: string, now = new Date()) {
  const day = reviewDay(now);
  const effective = sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate})`;
  const rows = await db.select(taskColumns).from(tasks).where(and(open(userId), sql`${effective} <= ${day}`))
    .orderBy(effective, tasks.createdAt, tasks.id).catch(redactFailure);
  return {
    reviewDay: day, nextDay: addDays(day, 1),
    tasks: rows.map(row => row.startTime ? { ...row, startTime: normalizeTime(row.startTime) } : row),
  };
}

export async function getPlanning(userId: string, now = new Date()) {
  const [day, inbox, projectTasks] = await Promise.all([
    getDay(userId, addDays(reviewDay(now), 1), now),
    db.select(taskColumns).from(tasks).where(and(open(userId), isNull(tasks.plannedDate), isNull(tasks.projectId))).orderBy(sql`case when ${tasks.important} = true then 0 else 1 end`, tasks.createdAt),
    projectSuggestions(userId, reviewDay(now)),
  ]).catch(redactFailure);
  return { day, inbox, projectTasks };
}

function invalid(message: import("./i18n/errors.ts").ErrorKey = "dataInvalid"): never {
  throw new ValidationError(message);
}

function duration(value: number) {
  if (value === null || value === undefined) throw new ValidationError("estimateRequired");
  if (!Number.isInteger(value)) throw new ValidationError("estimateInvalid");
  return parseTaskEstimate(String(value));
}

function parseVersion(value: string) {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) invalid();
  return value;
}

function parseUndo(undo: TaskUndo): TaskUndo {
  const id = parseTaskId(undo?.id).toLowerCase();
  const { before } = undo;
  if (before?.deleted !== false || before.completedAt !== null) invalid();
  const plannedDate = before.plannedDate === null ? null : parseRequiredDate(before.plannedDate);
  const startTime = before.startTime === null ? null : parseRequiredTime(before.startTime);
  if (startTime && !plannedDate) invalid();
  return { id, version: parseVersion(undo.version), before: { plannedDate, startTime, completedAt: null, deleted: false } };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function own(userId: string, id: string) {
  return and(eq(tasks.userId, userId), eq(tasks.id, id));
}

async function lock(tx: Tx, userId: string, id: string) {
  const [row] = await tx.select().from(tasks).where(own(userId, id)).for("update");
  return row;
}

async function change(tx: Tx, row: Task, decision: Decision, at: Date): Promise<TaskUndo> {
  let patch;
  if (decision.to === "drop") {
    patch = await courseForTask(tx, row.userId, row.id) ? { plannedDate: null, startTime: null } : { deletedAt: at };
  } else if (decision.to === "done") {
    const day = reviewDay(at);
    patch = { completedAt: day === localDate(at) ? at : vietnamInstant(day, MINUTES_PER_DAY - 1) };
  } else {
    patch = { plannedDate: decision.to === "date" ? decision.date : null, startTime: null };
  }
  const [updated] = await tx.update(tasks).set(patch).where(own(row.userId, row.id)).returning({ version });
  const before = { plannedDate: row.plannedDate, startTime: row.startTime && normalizeTime(row.startTime),
    completedAt: null, deleted: false };
  return { id: row.id, version: updated.version, before };
}

const stale = "undoStale";
async function restore(tx: Tx, userId: string, { id, before, version: expected }: TaskUndo) {
  const [restored] = await tx.update(tasks).set({
    plannedDate: before.plannedDate, startTime: before.startTime, completedAt: null, deletedAt: null,
  }).where(and(own(userId, id), eq(version, expected),
    before.startTime ? sql`${tasks.durationMinutes} is not null` : undefined)).returning({ id: tasks.id });
  if (!restored) invalid(stale);
}

async function purge(tx: Tx, userId: string, at: Date) {
  const cutoff = new Date(at.getTime() - 86400000);
  for (const table of [tasks, events]) {
    await tx.delete(table).where(and(eq(table.userId, userId), lt(table.deletedAt, cutoff)));
  }
}

function urgentWindow(at: Date, minutes: number) {
  const today = localDate(at);
  const start = localTimeMinutes(at);
  const end = start + minutes;
  function overlaps(date: string, item: { startTime: string; durationMinutes: number; travelMinutes: number }) {
    const time = diffDays(today, date) * MINUTES_PER_DAY + timeToMinutes(item.startTime);
    return time - item.travelMinutes < end && time + item.durationMinutes > start;
  }
  function eligible(row: Task) {
    if (row.completedAt || row.deletedAt) return false;
    if (!row.plannedDate) return row.dueDate !== null && row.dueDate <= today;
    if (row.plannedDate === today) return true;
    const { startTime, durationMinutes, travelMinutes } = row;
    return startTime && durationMinutes && overlaps(row.plannedDate, { startTime, durationMinutes, travelMinutes });
  }
  return { today, startTime: formatMinutesOfDay(start).time, end, overlaps, eligible };
}

async function preview(userId: string, at: Date, minutes: number): Promise<UrgentPreview> {
  const { today, startTime, end, overlaps } = urgentWindow(at, minutes);
  // A task can last 24 hours or start up to 12 hours after its travel begins.
  const offsets = [0, -1, 1, 2].filter(n => n <= 0 || n * MINUTES_PER_DAY - 720 < end);
  const days = await Promise.all(offsets.map(n => getDay(userId, addDays(today, n), at)));
  const result: UrgentPreview = { startTime, overlapping: [], events: [], others: [] };
  for (const day of days) {
    for (const item of day.timed) {
      if (item.done) continue;
      if (overlaps(item.date, item)) {
        (item.kind === "event" ? result.events : result.overlapping).push(item);
      } else if (item.kind === "task" && item.date === today) result.others.push(item.task);
    }
  }
  result.others.push(...days[0].untimed, ...days[0].overdue.filter(task => !task.plannedDate));
  return result;
}

function parseDisplaced<T extends { id: string }>(id: string, items: T[], parse: (item: T) => T) {
  if (!Array.isArray(items) || items.length > 100) invalid();
  const seen = new Set([id]);
  return Array.from(items, item => {
    const parsed = parse(item);
    if (seen.has(parsed.id)) invalid();
    seen.add(parsed.id);
    return parsed;
  }).sort((a, b) => a.id.localeCompare(b.id));
}

function parseUrgent(input: UrgentInput) {
  const id = parseTaskId(input?.id).toLowerCase();
  const displaced = parseDisplaced(id, input.displaced, item => {
    if (item?.to !== "tomorrow" && item?.to !== "inbox") invalid();
    return { id: parseTaskId(item.id).toLowerCase(), to: item.to };
  });
  return { id, displaced, categoryId: parseCategoryId(input.categoryId ?? null), title: parseTitle(input.title), durationMinutes: duration(input.durationMinutes) };
}

const version = sql<string>`xmin::text`;

async function saveUrgent(userId: string, input: UrgentInput, at: Date): Promise<{ undo: UrgentUndo | null }> {
  const { id, title, durationMinutes } = input;
  const { today, startTime, eligible } = urgentWindow(at, durationMinutes);
  return accountWrite(userId, async tx => {
    await checkCategory(tx, userId, input.categoryId);
    const [inserted] = await tx.insert(tasks).values({ id, userId, categoryId: input.categoryId, title, durationMinutes, plannedDate: today, startTime, urgent: true })
      .onConflictDoNothing({ target: tasks.id }).returning({ version });
    if (!inserted) {
      if (!(await lock(tx, userId, id))) throw new Error("Duplicate id");
      return { undo: null };
    }
    const displaced: TaskUndo[] = [];
    for (const item of input.displaced) {
      const row = await lock(tx, userId, item.id);
      if (!row || !eligible(row)) invalid("taskChanged");
      displaced.push(await change(tx, row, item.to === "inbox" ? { to: "inbox" }
        : { to: "date", date: addDays(today, 1) }, at));
    }
    return { undo: { id, version: inserted.version, displaced } };
  });
}

export function createReviewActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  const common = { getUser: deps.getUser, fallbackError: ACTION_ERROR.update };
  return {
    updateTodayTasks(ids: string[], today: string, decision: BulkDecision) {
      return runDataAction({
        ...common,
        parse: () => {
          if (!Array.isArray(ids) || !ids.length || ids.length > 1000) invalid();
          if (decision?.to === "date") {
            if (parseRequiredDate(decision.date) <= today) invalid("reviewDateInvalid");
          } else if (decision?.to !== "done" && decision?.to !== "inbox") invalid();
          return ids.map(parseTaskId);
        },
        run: async (user, taskIds) => {
          const at = now();
          if (today !== localDate(at)) invalid("taskReload");
          await accountWrite(user.id, async tx => {
            const patch = decision.to === "done" ? { completedAt: at }
              : { plannedDate: decision.to === "date" ? decision.date : null, startTime: null };
            const updated = await tx.update(tasks).set(patch).where(and(
              open(user.id), inArray(tasks.id, taskIds),
              sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate}) <= ${today}`,
            )).returning({ id: tasks.id });
            if (updated.length !== taskIds.length) invalid("taskReload");
          });
          deps.revalidate();
          return taskIds.length;
        },
      });
    },
    decideTask(id: string, decision: Decision) {
      return runDataAction({
        ...common,
        parse: () => {
          if (decision?.to === "date") parseRequiredDate(decision.date);
          else if (decision?.to !== "drop" && decision?.to !== "done" && decision?.to !== "inbox") invalid();
          return parseTaskId(id);
        },
        run: async (user, taskId) => {
          const at = now();
          const day = reviewDay(at);
          if (decision.to === "date" && decision.date <= day) invalid("reviewDateInvalid");
          const undo = await accountWrite(user.id, async tx => {
            const row = await lock(tx, user.id, taskId);
            const effective = row?.plannedDate ?? row?.dueDate;
            const fromInbox = decision.to === "date" && decision.date === addDays(day, 1) && row?.plannedDate === null;
            if (!row || row.deletedAt || row.completedAt || (!fromInbox && (!effective || effective > day))) {
              invalid("taskReload");
            }
            const result = await change(tx, row, decision, at);
            if (decision.to === "drop") await purge(tx, user.id, at);
            return result;
          });
          deps.revalidate();
          return { undo };
        },
      });
    },
    undoDecision(undo: TaskUndo) {
      return runReminderAction({
        now,
        ...common, parse: () => parseUndo(undo), onSuccess: deps.revalidate,
        mutate: async (user, input) => {
          await accountWrite(user.id, tx => restore(tx, user.id, input));
          return { kind: "task", id: input.id };
        },
      });
    },
    previewUrgent(minutes: number) {
      return runDataAction({
        ...common, fallbackError: ACTION_ERROR.load, parse: () => duration(minutes),
        run: (user, value) => preview(user.id, now(), value),
      });
    },
    async addUrgent(input: UrgentInput) {
      let warning = false;
      const saved = await runDataAction({
        ...common, fallbackError: ACTION_ERROR.save, sessionError: ACTION_ERROR.sessionExpiredWithDraft,
        parse: () => parseUrgent(input),
        run: async (user, parsed) => {
          // Urgent tasks start now, so their default lead is already past. Displaced tasks lose their start.
          const result = await saveUrgent(user.id, parsed, now());
          if (!result.undo) warning = !!(await scheduleUser(user.id, now(), {kind:"task", id:parsed.id})).reminderWarning;
          deps.revalidate();
          return result;
        },
      });
      return saved.ok && warning ? { ...saved, reminderWarning: true as const } : saved;
    },
    undoUrgent(undo: UrgentUndo) {
      return runReminderAction({
        now,
        ...common, onSuccess: deps.revalidate,
        parse: () => {
          const id = parseTaskId(undo?.id).toLowerCase();
          return { id, version: parseVersion(undo.version), displaced: parseDisplaced(id, undo.displaced, parseUndo) };
        },
        mutate: async (user, input) => accountWrite(user.id, async tx => {
          const at = now();
          const [removed] = await tx.update(tasks).set({ deletedAt: at })
            .where(and(own(user.id, input.id), open(user.id), eq(version, input.version))).returning({ id: tasks.id });
          if (!removed) invalid(stale);
          for (const item of input.displaced) await restore(tx, user.id, item);
          await purge(tx, user.id, at);
          const ids = input.displaced.filter(item => item.before.startTime).map(item => item.id);
          return ids.length ? { kind: "tasks" as const, ids } : true;
        }),
      });
    },
  };
}
