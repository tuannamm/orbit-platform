"use server";

import { revalidatePath } from "next/cache";
import { createActions } from "@/lib/day";
import { getUser } from "@/lib/session";
import type { ActionResult } from "@/lib/tasks";

const actions = createActions({
  getUser,
  revalidate: () => revalidatePath("/", "layout"),
});

export async function addTask(form: FormData): Promise<ActionResult> {
  return actions.addTask(form);
}

export async function updateTask(id: string, form: FormData): Promise<ActionResult> {
  return actions.updateTask(id, form);
}

export async function deleteTask(id: string): Promise<ActionResult> {
  return actions.deleteTask(id);
}

export async function restoreTask(id: string): Promise<ActionResult> {
  return actions.restoreTask(id);
}

export async function setTaskDone(id: string, done: boolean): Promise<ActionResult> {
  return actions.setTaskDone(id, done);
}

export async function planToday(id: string): Promise<ActionResult> {
  return actions.planToday(id);
}

export async function addEvent(form: FormData): Promise<ActionResult> {
  return actions.addEvent(form);
}

export async function updateEvent(id: string, form: FormData): Promise<ActionResult> {
  return actions.updateEvent(id, form);
}

export async function deleteEvent(id: string): Promise<ActionResult> {
  return actions.deleteEvent(id);
}

export async function restoreEvent(id: string): Promise<ActionResult> {
  return actions.restoreEvent(id);
}

export async function cancelOccurrence(id: string, date: string): Promise<ActionResult> {
  return actions.cancelOccurrence(id, date);
}

export async function restoreOccurrence(id: string, date: string): Promise<ActionResult> {
  return actions.restoreOccurrence(id, date);
}

export async function loadMonth(month: string): Promise<ActionResult<Record<string, number>>> {
  return actions.loadMonth(month);
}
