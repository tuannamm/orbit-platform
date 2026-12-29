"use server";

import { revalidatePath } from "next/cache";
import { createHabitActions } from "@/lib/habits";
import { getHabitReviews } from "@/lib/habit-review";
import { historyRows } from "@/lib/habit-review-state";
import { getHabitEntries } from "@/lib/habit-entries";
import { parseTaskId, parseRequiredDate } from "@/lib/tasks";
import { addDaysIso, shiftMonthKey } from "@/lib/ui-dates";
import { getUser } from "@/lib/session";

const actions = createHabitActions({ getUser, revalidate: () => revalidatePath("/habits") });

export async function saveHabit(form: FormData) {
  return actions.saveHabit(form);
}

export async function saveGroup(form: FormData) {
  return actions.saveGroup(form);
}

export async function changeHabit(id: string, action: "pause" | "resume" | "archive" | "restore" | "delete" | "up" | "down") {
  return actions.changeHabit(id, action);
}

export async function changeGroup(id: string, action: "delete" | "up" | "down" | "move", targetId?: string) {
  return actions.changeGroup(id, action, targetId);
}

export async function saveHabitReview(form: FormData) {
  return actions.saveHabitReview(form);
}

export async function saveHabitEntry(form: FormData) {
  return actions.saveHabitEntry(form);
}

export async function habitMonth(id: string, month: string) {
  const user = await getUser();
  if (!user || typeof month !== "string" || month < "1000-01" || month > "9998-12") throw Error("Invalid request");
  const from = parseRequiredDate(month + "-01");
  const to = addDaysIso(shiftMonthKey(month, 1) + "-01", -1);
  const habitId = parseTaskId(id);
  const [entries, reviews] = await Promise.all([
    getHabitEntries(user.id, from, to, habitId), getHabitReviews(user.id, from, to),
  ]);
  return historyRows(entries, reviews, habitId);
}

export async function clearHabits(mode: "sample" | "all") {
  return actions.clearHabits(mode);
}

export async function saveReflection(form: FormData) {
  return actions.saveReflection(form);
}
