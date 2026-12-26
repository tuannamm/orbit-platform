"use server";

import { revalidatePath } from "next/cache";
import { createFileActions, type TaskFileUndo } from "@/lib/files";
export type { TaskFileItem, TaskFileUndo } from "@/lib/files";
import { getUser } from "@/lib/session";

const fileActions = createFileActions({
  getUser,
  revalidate: () => revalidatePath("/", "layout"),
});

export async function listTaskFiles(taskId: string) {
  return fileActions.listTaskFiles(taskId);
}

export async function prepareTaskFileUpload(input: {
  taskId: string;
  name: string;
  type: string;
  size: number;
  width: number | null;
  height: number | null;
}) {
  return fileActions.prepareUpload(input);
}

export async function completeTaskFileUpload(taskId: string, fileId: string) {
  return fileActions.completeUpload(taskId, fileId);
}

export async function cancelPendingTaskFile(taskId: string, fileId: string) {
  return fileActions.cancelPendingUpload(taskId, fileId);
}

export async function deleteTaskFile(taskId: string, fileId: string) {
  return fileActions.deleteFile(taskId, fileId);
}

export async function restoreTaskFile(undo: TaskFileUndo) {
  return fileActions.restoreFile(undo);
}
