"use server";

import { revalidatePath } from "next/cache";
import { createHabitActions } from "@/lib/habits";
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

export async function saveHabitEntry(form: FormData) {
  return actions.saveHabitEntry(form);
}
