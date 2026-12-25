"use server";

import { revalidatePath } from "next/cache";
import { createReviewActions, type Decision, type TaskUndo, type UrgentInput, type UrgentUndo } from "@/lib/review";
import { getUser } from "@/lib/session";

export type { Decision, TaskState, TaskUndo, UrgentInput, UrgentPreview, UrgentUndo } from "@/lib/review";

const actions = createReviewActions({
  getUser,
  revalidate: () => revalidatePath("/", "layout"),
});

export async function decideTask(id: string, decision: Decision) {
  return actions.decideTask(id, decision);
}

export async function undoDecision(undo: TaskUndo) {
  return actions.undoDecision(undo);
}

export async function previewUrgent(durationMinutes: number) {
  return actions.previewUrgent(durationMinutes);
}

export async function addUrgent(input: UrgentInput) {
  return actions.addUrgent(input);
}

export async function undoUrgent(undo: UrgentUndo) {
  return actions.undoUrgent(undo);
}
