import { and, between, eq, inArray } from "drizzle-orm";
import { db, type Tx } from "../db/index.ts";
import { habitEntries, habitReviews, habits } from "../db/schema.ts";
import { reviewRevision } from "./habit-review-state.ts";
import { canLogHabit, isHabitDue } from "./habit-schedule.ts";
import { localDate, parseFormData, parseNotes, parseRequiredDate, parseTaskId, ValidationError } from "./tasks.ts";

export async function getHabitReviews(userId: string, from: string, to: string, reader: Tx | typeof db = db) {
  return reader.select({
    date: habitReviews.date, habitIds: habitReviews.habitIds, zeroIds: habitReviews.zeroIds,
    note: habitReviews.note, closedAt: habitReviews.closedAt,
  }).from(habitReviews).where(and(eq(habitReviews.userId, userId), between(habitReviews.date, from, to)))
    .orderBy(habitReviews.date);
}

export async function getHabitReview(userId: string, date: string, reader: Tx | typeof db = db) {
  const [review] = await getHabitReviews(userId, date, date, reader);
  if (!review) return null;
  const { habitIds, zeroIds, note, closedAt } = review;
  return { habitIds, zeroIds, note, closedAt };
}

export async function writeHabitReview(tx: Tx, userId: string, form: FormData): Promise<"stale" | void> {
  const date = parseRequiredDate(parseFormData(form).get("date"));
  const action = form.get("action");
  if (!canLogHabit(date, localDate()) || (action !== "close" && action !== "reopen")) throw new ValidationError("formInvalid");
  const current = await getHabitReview(userId, date, tx);
  if (action === "reopen") {
    if (!current || current.closedAt.toISOString() !== form.get("closedAt")) return "stale";
    await tx.delete(habitReviews).where(and(eq(habitReviews.userId, userId), eq(habitReviews.date, date)));
    return;
  }
  if (current) return "stale";
  const note = parseNotes(form.get("note") ?? "").trim();
  const zeroIds = form.getAll("zeroId").map(parseTaskId);
  const rows = await tx.select().from(habits).where(eq(habits.userId, userId));
  const habitIds = rows.filter(h => !h.pausedAt && !h.archivedAt && isHabitDue(h, date)).map(h => h.id);
  if (!habitIds.length) throw new ValidationError("formInvalid");
  const entries = await tx.select().from(habitEntries)
    .where(and(inArray(habitEntries.habitId, habitIds), eq(habitEntries.date, date)));
  if (form.get("revision") !== reviewRevision(rows, entries, date)) return "stale";
  const recorded = new Set(entries.map(e => e.habitId));
  const blank = new Set(habitIds.filter(id => !recorded.has(id)));
  if (zeroIds.length !== blank.size || !zeroIds.every(id => blank.delete(id))) throw new ValidationError("formInvalid");
  await tx.insert(habitReviews).values({ userId, date, habitIds, zeroIds, note });
}
