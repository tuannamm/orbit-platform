import { and, eq, or } from "drizzle-orm";
import { db, type Tx } from "../db/index.ts";
import { habitReflections as notes } from "../db/schema.ts";
import { periodRange, type Period } from "./habit-period.ts";
import { localDate, parseFormData, parseNotes, parseRequiredDate, ValidationError } from "./tasks.ts";

function key(userId: string, date: string, period: Period) {
  return and(eq(notes.userId, userId), eq(notes.period, period), eq(notes.start, periodRange(date, period).start));
}

export function getReflections(userId: string, date: string) {
  return db.select({ period: notes.period, note: notes.note, revision: notes.revision }).from(notes)
    .where(or(key(userId, date, "week"), key(userId, date, "month")));
}

export async function writeReflection(tx: Tx, userId: string, form: FormData) {
  const period = parseFormData(form).get("period");
  const start = parseRequiredDate(form.get("start"));
  const note = parseNotes(form.get("note")).trim();
  if ((period !== "week" && period !== "month") || start > localDate() || periodRange(start, period).start !== start)
    throw new ValidationError("formInvalid");
  const where = key(userId, start, period);
  const [current] = await tx.select({ revision: notes.revision }).from(notes).where(where);
  if ((current?.revision ?? "") !== form.get("revision")) return "stale" as const;
  if (!note) await tx.delete(notes).where(where);
  else if (current) await tx.update(notes).set({ note, revision: crypto.randomUUID() }).where(where);
  else await tx.insert(notes).values({ userId, period, start, note });
}
