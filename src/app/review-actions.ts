"use server";

import { revalidatePath } from "next/cache";
import { createReviewActions, type BulkDecision, type UrgentInput, type UrgentUndo } from "@/lib/review";
import { getUser } from "@/lib/session";

export type { UrgentInput, UrgentPreview, UrgentUndo } from "@/lib/review";

const actions = createReviewActions({
  getUser,
  revalidate: () => revalidatePath("/", "layout"),
});

export async function updateTodayTasks(ids: string[], today: string, decision: BulkDecision) {
  return actions.updateTodayTasks(ids, today, decision);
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
