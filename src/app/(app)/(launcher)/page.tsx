import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { habits, journalEntries, notes } from "@/db/schema";
import { getHabitEntries } from "@/lib/habit-entries";
import { getHabitReviews } from "@/lib/habit-review";
import { habitDays } from "@/lib/habit-period";
import Launcher from "./launcher";
import { countDue } from "@/lib/lingo-data";
import { redirect } from "next/navigation";
import { getDay } from "@/lib/day";
import { dayTabContents } from "@/lib/day-tabs";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export const metadata = { title: "Orbit" };

export default async function OrbitHome({ searchParams }: PageProps<"/">) {
  // Keep existing reminders and bookmarked day views working.
  const params = await searchParams;
  const day = new URLSearchParams();
  for (const key of ["date", "tab", "quadrant"]) {
    const value = params[key];
    if (typeof value === "string") day.set(key, value);
  }
  if (day.size) redirect(`/plan?${day}`);

  const now = new Date();
  const today = localDate(now);
  const user = await requireUser();
  const [data, goals, entries, reviews, [journal], [note], lingoDue] = await Promise.all([
    getDay(user.id, today, now),
    db.select().from(habits).where(and(eq(habits.userId, user.id), isNull(habits.archivedAt), isNull(habits.pausedAt))),
    getHabitEntries(user.id, today, today),
    getHabitReviews(user.id, today, today),
    db.select({ written: sql<boolean>`btrim(${journalEntries.body}, E' \n\r\t') <> '' or jsonb_array_length(${journalEntries.photos}) > 0` })
      .from(journalEntries).where(and(eq(journalEntries.userId, user.id), eq(journalEntries.day, today))),
    db.select({ id: notes.id, title: notes.title }).from(notes)
      .where(and(eq(notes.userId, user.id), isNull(notes.deletedAt))).orderBy(desc(notes.updatedAt), notes.id).limit(1),
    countDue(user.id, today),
  ]);
  const days = goals.flatMap(goal => habitDays(goal, entries.filter(e => e.habitId === goal.id), reviews, [], today, today, today));
  const { doneOfDay, all } = dayTabContents(data);
  return <Launcher stats={{
    today, doneOfDay, all, lingoDue, minutes: data.totals.durationMinutes + data.totals.travelMinutes,
    met: days.filter(d => d.status === "met").length,
    missing: days.filter(d => d.status === "missing").length,
    written: journal?.written ?? false, note: note ?? null,
  }} />;
}
