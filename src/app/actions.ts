"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { getUser } from "@/lib/session";
import {
  ACTION_ERROR,
  type ActionResult,
  formatLogError,
  localDate,
  parseAddTaskForm,
  parseDone,
  parseTaskId,
  parseUpdateTaskForm,
  runTaskAction,
} from "@/lib/tasks";

function ownTask(id: string, userId: string) {
  return and(eq(tasks.id, id), eq(tasks.userId, userId));
}

function revalidate() {
  revalidatePath("/", "layout");
}

function logError(action: string) {
  return (error: unknown) => {
    console.error(formatLogError(action, error));
  };
}

export async function addTask(form: FormData): Promise<ActionResult> {
  return runTaskAction({
    parse: () => parseAddTaskForm(form),
    getUser,
    mutate: async (user, input) => {
      await db.insert(tasks).values({ userId: user.id, title: input.title });
      return true;
    },
    onSuccess: revalidate,
    onError: logError("addTask"),
    fallbackError: ACTION_ERROR.save,
    sessionError: ACTION_ERROR.sessionExpiredWithDraft,
  });
}

export async function setTaskDone(id: string, done: boolean): Promise<ActionResult> {
  return runTaskAction({
    parse: () => ({ id: parseTaskId(id), done: parseDone(done) }),
    getUser,
    mutate: async (user, input) => {
      const updated = await db
        .update(tasks)
        .set({ completedAt: input.done ? new Date() : null })
        .where(ownTask(input.id, user.id))
        .returning({ id: tasks.id });
      return updated.length > 0;
    },
    onSuccess: revalidate,
    onError: logError("setTaskDone"),
    fallbackError: ACTION_ERROR.update,
    sessionError: ACTION_ERROR.sessionExpired,
  });
}

export async function planToday(id: string): Promise<ActionResult> {
  return runTaskAction({
    parse: () => parseTaskId(id),
    getUser,
    mutate: async (user, taskId) => {
      const updated = await db
        .update(tasks)
        .set({ plannedDate: localDate() })
        .where(ownTask(taskId, user.id))
        .returning({ id: tasks.id });
      return updated.length > 0;
    },
    onSuccess: revalidate,
    onError: logError("planToday"),
    fallbackError: ACTION_ERROR.update,
    sessionError: ACTION_ERROR.sessionExpired,
  });
}

export async function updateTask(id: string, form: FormData): Promise<ActionResult> {
  return runTaskAction({
    parse: () => ({ id: parseTaskId(id), ...parseUpdateTaskForm(form) }),
    getUser,
    mutate: async (user, input) => {
      const updated = await db
        .update(tasks)
        .set({
          title: input.title,
          notes: input.notes,
          plannedDate: input.plannedDate,
          dueDate: input.dueDate,
        })
        .where(ownTask(input.id, user.id))
        .returning({ id: tasks.id });
      return updated.length > 0;
    },
    onSuccess: revalidate,
    onError: logError("updateTask"),
    fallbackError: ACTION_ERROR.save,
    sessionError: ACTION_ERROR.sessionExpiredWithDraft,
  });
}

export async function deleteTask(id: string): Promise<ActionResult> {
  return runTaskAction({
    parse: () => parseTaskId(id),
    getUser,
    mutate: async (user, taskId) => {
      const deleted = await db
        .delete(tasks)
        .where(ownTask(taskId, user.id))
        .returning({ id: tasks.id });
      return deleted.length > 0;
    },
    onSuccess: revalidate,
    onError: logError("deleteTask"),
    fallbackError: ACTION_ERROR.delete,
    sessionError: ACTION_ERROR.sessionExpired,
  });
}
