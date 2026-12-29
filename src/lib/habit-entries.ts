import { and, between, eq } from "drizzle-orm";
import { db, type Tx } from "../db/index.ts";
import { habitEntries as entries, habits } from "../db/schema.ts";
import { getHabitReview } from "./habit-review.ts";
import { isHabitDue } from "./habit-schedule.ts";
import { timeToMinutes, vietnamInstant } from "./schedule.ts";
import { localDate, localTimeMinutes, parseNotes, parseRequiredTime, parseFormData, parseRequiredDate, parseTaskId, ValidationError } from "./tasks.ts";

export async function getHabitEntries(userId: string, from: string, to: string, habitId?: string) {
  return db.select({
    id: entries.id, habitId: entries.habitId, date: entries.date, amount: entries.amount,
    recordedAt: entries.recordedAt, note: entries.note,
  }).from(entries).innerJoin(habits, eq(entries.habitId, habits.id))
    .where(and(eq(habits.userId, userId), between(entries.date, from, to), habitId ? eq(entries.habitId, habitId) : undefined))
    .orderBy(entries.date, entries.recordedAt, entries.id);
}

function invalid(): never {
  throw new ValidationError("formInvalid");
}

export async function writeHabitEntry(tx: Tx, userId: string, form: FormData): Promise<"missing" | "locked" | void> {
  const habitId = parseTaskId(parseFormData(form).get("habitId"));
  const date = parseRequiredDate(form.get("date"));
  const action = form.get("action");
  if (date > localDate()) invalid();
  const [habit] = await tx.select().from(habits).where(and(eq(habits.id, habitId), eq(habits.userId, userId)));
  if (!habit) return "missing";
  if (habit.archivedAt || habit.pausedAt || !isHabitDue(habit, date)) invalid();

  if (await getHabitReview(userId, date, tx)) return "locked";

  const day = and(eq(entries.habitId, habitId), eq(entries.date, date));
  if (action === "delete") {
    const [row] = await tx.delete(entries).where(and(day, eq(entries.id, parseTaskId(form.get("id"))))).returning({ id: entries.id });
    if (!row) return "missing";
    return;
  }

  const note = form.has("note") ? parseNotes(form.get("note")).trim() || null : undefined;
  const time = form.get("time");
  const recordedAt = time ? vietnamInstant(date, timeToMinutes(parseRequiredTime(time)))
    : action === "edit" || date === localDate() ? undefined : vietnamInstant(date, localTimeMinutes());
  if (recordedAt && recordedAt > new Date()) invalid();
  const details = { note, recordedAt };
  // A single zero marks a skipped day. Undo it before adding any observations.
  const single = habit.measure === "check" && habit.direction === "build" && habit.period === "day" && Number(habit.target) === 1;
  const [conflict] = await tx.select({ id: entries.id }).from(entries)
    .where(action === "skip" || (single && action === "add") ? day : and(day, eq(entries.amount, "0"))).limit(1);
  if (conflict) invalid();
  if (action === "skip") {
    await tx.insert(entries).values({ ...details, habitId, date, amount: "0" });
    return;
  }

  const raw = form.get("amount");
  if (typeof raw !== "string" || !/^\d{1,11}([.,]\d{1,3})?$/.test(raw)) invalid();
  const amount = raw.replace(",", ".");
  if (!Number(amount) || (habit.measure === "check" && Number(amount) !== 1)) invalid();
  if (action === "add") {
    await tx.insert(entries).values({ ...details, habitId, date, amount });
  } else if (action === "edit") {
    const [row] = await tx.update(entries).set({ ...details, amount, updatedAt: new Date() })
      .where(and(day, eq(entries.id, parseTaskId(form.get("id"))))).returning({ id: entries.id });
    if (!row) return "missing";
  } else invalid();
}
