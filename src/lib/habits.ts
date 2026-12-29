import { writeReflection } from "./habit-reflections.ts";
import { and, eq, isNull, max } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { habitEntries, habitGoalHistory, habitGroups, habits } from "../db/schema.ts";
import { checkCategory, getCategories } from "./categories.ts";
import { COLOR_KEYS } from "./category-colors.ts";
import { writeHabitReview } from "./habit-review.ts";
import { clearHabitData } from "./habit-data.ts";
import { writeHabitEntry } from "./habit-entries.ts";
import { formatLogError, parseCategoryId, parseDate, parseFormData, parseNotes, parseTaskId, ValidationError } from "./tasks.ts";

export async function getHabits(userId: string) {
  const [groups, rows, categories] = await Promise.all([
    db.select({ id: habitGroups.id, name: habitGroups.name, position: habitGroups.position })
      .from(habitGroups).where(eq(habitGroups.userId, userId))
      .orderBy(habitGroups.position, habitGroups.id),
    db.select({
      id: habits.id, name: habits.name, position: habits.position,
      groupId: habits.groupId, categoryId: habits.categoryId, archivedAt: habits.archivedAt,
      startDate: habits.startDate, target: habits.target, measure: habits.measure, binaryLimit: habits.binaryLimit,
      color: habits.color, icon: habits.icon, step: habits.step, notes: habits.notes,
      frequency: habits.frequency, days: habits.days, intervalDays: habits.intervalDays, pausedAt: habits.pausedAt,
      direction: habits.direction, period: habits.period, unit: habits.unit,
    }).from(habits).where(eq(habits.userId, userId)).orderBy(habits.position, habits.id),
    getCategories(userId),
  ]);
  return { groups, habits: rows, categories };
}

export async function habitsResponse(getUser: () => Promise<{ id: string } | null | undefined>, load = getHabits) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const user = await getUser();
    if (!user) return new Response("Unauthorized", { status: 401, headers });
    return Response.json(await load(user.id), { headers });
  } catch (error) {
    console.error(formatLogError("habits", error));
    return new Response("Habits failed", { status: 500, headers });
  }
}

type Habit = typeof habits.$inferSelect;
type GroupAction = "up" | "down" | "move" | "delete";
type HabitAction = "pause" | "resume" | "archive" | "restore" | "up" | "down" | "delete";
type Result = { ok: boolean; error?: string };

function invalid(): never {
  throw new ValidationError("formInvalid");
}

function field(form: FormData, key: string, fallback = "") {
  const value = form.get(key) ?? fallback;
  if (typeof value !== "string" || value.includes("\0")) invalid();
  return value.trim().normalize();
}

function nameOf(form: FormData, maxLength: number) {
  const name = field(form, "name");
  if (!name || [...name].length > maxLength) invalid();
  return name;
}

function choice<const T extends string>(value: string, values: readonly T[]) {
  return values.find(item => item === value) ?? invalid();
}

function decimal(value: string) {
  if (!/^\d{1,11}([.,]\d{1,3})?$/.test(value)) invalid();
  return Number(value.replace(",", ".")).toFixed(3);
}

function habitFields(form: FormData) {
  const direction = choice(field(form, "direction"), ["build", "limit"]);
  const yesNo = field(form, "measure") === "yesNo";
  const measure = yesNo ? "check" : choice(field(form, "measure"), ["check", "quantity", "duration"]);
  const period = yesNo ? "day" : choice(field(form, "period"), ["day", "week", "month"]);
  const frequency = choice(field(form, "frequency", "daily"), ["daily", "weekdays", "monthdays", "interval"]);
  const days: number[] = [];
  if (frequency === "weekdays" || frequency === "monthdays") {
    const raw = field(form, "days");
    if (raw.length > 92 || !/^\d{1,2}(,\d{1,2})*$/.test(raw)) invalid();
    for (const day of raw.split(",").map(Number)) {
      if (day < 1 || day > (frequency === "weekdays" ? 7 : 31) || days.includes(day)) invalid();
      days.push(day);
    }
    days.sort((a, b) => a - b);
  }
  const intervalDays = frequency === "interval" ? Number(field(form, "intervalDays")) : 1;
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) invalid();
  const target = decimal(yesNo ? (direction === "limit" ? "0" : "1") : field(form, "target"));
  const step = decimal(field(form, "step", "1"));
  if ((direction === "build" && !Number(target)) || !Number(step)) invalid();
  if (measure === "check" && (!Number.isInteger(Number(target)) || Number(step) !== 1)) invalid();
  const unit = measure === "quantity" ? field(form, "unit") : null;
  if (unit !== null && (!unit || [...unit].length > 24)) invalid();
  const icon = field(form, "icon", "circle-check");
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(icon)) invalid();
  return {
    name: nameOf(form, 120), groupId: parseCategoryId(form.get("groupId")), categoryId: parseCategoryId(form.get("categoryId")),
    icon, color: choice(field(form, "color", "violet"), COLOR_KEYS), notes: parseNotes(form.get("notes") ?? ""),
    binaryLimit: yesNo && direction === "limit",
    direction, measure, period, frequency, days, intervalDays, target, step, unit,
    startDate: parseDate(form.get("startDate")) ?? invalid(),
  };
}

function goalOf({ direction, measure, period, target, unit, startDate, frequency, days, intervalDays }: ReturnType<typeof habitFields> | Habit) {
  return { direction, measure, period, target, unit, startDate, frequency, days, intervalDays };
}

function owned(table: typeof habits | typeof habitGroups, userId: string, id: string) {
  return and(eq(table.userId, userId), eq(table.id, id));
}

async function reorder(tx: Tx, table: typeof habits | typeof habitGroups, userId: string, id: string,
  action: "up" | "down" | "move", targetId?: string, habit?: Habit) {
  const rows = await tx.select({ id: table.id, position: table.position }).from(table)
    .where(and(eq(table.userId, userId), habit && isNull(habits.archivedAt),
      habit && (habit.groupId ? eq(habits.groupId, habit.groupId) : isNull(habits.groupId))))
    .orderBy(table.position, table.id);
  const index = rows.findIndex(row => row.id === id);
  if (index < 0) invalid();
  const [item] = rows.splice(index, 1);
  let destination = action === "up" ? index - 1 : index + 1;
  if (action === "move") {
    if (targetId === id) return;
    destination = targetId === undefined ? rows.length : rows.findIndex(row => row.id === targetId);
    if (destination < 0) invalid();
  }
  rows.splice(Math.max(0, destination), 0, item);
  for (const [position, row] of rows.entries()) {
    if (position !== row.position) await tx.update(table).set({ position }).where(owned(table, userId, row.id));
  }
}

export function createHabitActions(deps: { getUser: () => Promise<{ id: string } | null | undefined>; revalidate: () => void }) {
  async function change(write: (tx: Tx, userId: string) => Promise<"missing" | "duplicate" | "locked" | "stale" | void>): Promise<Result> {
    try {
      const user = await deps.getUser();
      if (!user) return { ok: false, error: "missing" };
      const error = await accountWrite(user.id, tx => write(tx, user.id));
      if (error) return { ok: false, error };
      deps.revalidate();
      return { ok: true };
    } catch (error) {
      if (error instanceof ValidationError) return { ok: false, error: "invalid" };
      console.error(formatLogError("habits.write", error));
      return { ok: false, error: "failed" };
    }
  }

  return {
    clearHabits(mode: "sample" | "all") {
      return change((tx, userId) => clearHabitData(tx, userId, mode));
    },
    saveReflection(form: FormData) {
      return change((tx, userId) => writeReflection(tx, userId, form));
    },
    saveHabitReview(form: FormData) {
      return change((tx, userId) => writeHabitReview(tx, userId, form));
    },
    saveHabitEntry(form: FormData) {
      return change((tx, userId) => writeHabitEntry(tx, userId, form));
    },
    saveHabit(form: FormData) {
      return change(async (tx, userId) => {
        const id = parseCategoryId(parseFormData(form).get("id"));
        const fields = habitFields(form);
        await checkCategory(tx, userId, fields.categoryId);
        if (fields.groupId) {
          const [group] = await tx.select({ id: habitGroups.id }).from(habitGroups).where(owned(habitGroups, userId, fields.groupId));
          if (!group) return "missing";
        }
        if (!id) {
          const [last] = await tx.select({ position: max(habits.position) }).from(habits).where(eq(habits.userId, userId));
          await tx.insert(habits).values({ ...fields, userId, position: (last.position ?? -1) + 1 });
          return;
        }
        const where = owned(habits, userId, id);
        const [existing] = await tx.select().from(habits).where(where);
        if (!existing) return "missing";
        if (existing.measure !== fields.measure || existing.unit !== fields.unit) {
          const [entry] = await tx.select({ id: habitEntries.id }).from(habitEntries).where(eq(habitEntries.habitId, id)).limit(1);
          if (entry) return "locked";
        }
        const previous = goalOf(existing);
        if (JSON.stringify(previous) !== JSON.stringify(goalOf(fields))) {
          await tx.insert(habitGoalHistory).values({ habitId: id, ...previous });
        }
        await tx.update(habits).set({
          ...fields, updatedAt: new Date(),
          ...(existing.categoryId !== fields.categoryId && { categoryUndoId: null }),
        }).where(where);
      });
    },
    saveGroup(form: FormData) {
      return change(async (tx, userId) => {
        const id = parseCategoryId(parseFormData(form).get("id"));
        const name = nameOf(form, 80);
        const rows = await tx.select().from(habitGroups).where(eq(habitGroups.userId, userId));
        if (id && !rows.some(row => row.id === id)) return "missing";
        if (rows.some(row => row.id !== id && row.name.toLowerCase() === name.toLowerCase())) return "duplicate";
        if (id) await tx.update(habitGroups).set({ name, updatedAt: new Date() }).where(owned(habitGroups, userId, id));
        else await tx.insert(habitGroups).values({ name, userId, position: rows.reduce((n, row) => Math.max(n, row.position + 1), 0) });
      });
    },
    changeGroup(id: string, action: GroupAction, targetId?: string) {
      return change(async (tx, userId) => {
        const where = owned(habitGroups, userId, parseTaskId(id));
        const [group] = await tx.select().from(habitGroups).where(where);
        if (!group) return "missing";
        if (action === "delete") {
          await tx.update(habits).set({ groupId: null, updatedAt: new Date() })
            .where(and(eq(habits.userId, userId), eq(habits.groupId, id)));
          await tx.delete(habitGroups).where(where);
        } else if (action === "up" || action === "down" || action === "move") {
          await reorder(tx, habitGroups, userId, id, action, targetId);
        } else invalid();
      });
    },
    changeHabit(id: string, action: HabitAction) {
      return change(async (tx, userId) => {
        const where = owned(habits, userId, parseTaskId(id));
        const [habit] = await tx.select().from(habits).where(where);
        if (!habit) return "missing";
        const now = new Date();
        switch (action) {
          case "up": case "down":
            return reorder(tx, habits, userId, id, action, undefined, habit);
          case "pause": case "resume":
            await tx.update(habits).set({ pausedAt: action === "pause" ? now : null, updatedAt: now }).where(where);
            break;
          case "archive": case "restore":
            await tx.update(habits).set({ archivedAt: action === "archive" ? now : null, updatedAt: now }).where(where);
            break;
          case "delete":
            await tx.delete(habits).where(where);
            break;
          default: invalid();
        }
      });
    },
  };
}
