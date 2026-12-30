"use server";

import { revalidatePath } from "next/cache";
import { createCategoryActions, type Category, type CategoryUndo } from "@/lib/categories";
export type { CategoryUndo } from "@/lib/categories";
import { getCalendarTask, getCalendarTasks, createProjectActions, type OpenTaskChoice, type ProjectUndo } from "@/lib/projects";
import { createSeriesActions, type SeriesApply, type SeriesStopUndo } from "@/lib/series";
export type { SeriesApply, SeriesStopUndo } from "@/lib/series";
import { createChecklistActions, type ChecklistDirection, type ChecklistUndo } from "@/lib/checklist";
export type { ChecklistDirection, ChecklistUndo } from "@/lib/checklist";
import { createActions } from "@/lib/day";
import { getUser } from "@/lib/session";
import type { ActionResult } from "@/lib/tasks";

const deps = {
  getUser,
  revalidate: () => revalidatePath("/", "layout"),
};
const actions = createActions(deps);
const categoryActions = createCategoryActions(deps);

export async function addTask(form: FormData): Promise<ActionResult> {
  return actions.addTask(form);
}

export async function updateTask(id: string, form: FormData) {
  return actions.updateTask(id, form);
}

const seriesActions = createSeriesActions(deps);

export async function applySeriesChanges(input: SeriesApply) {
  return seriesActions.applyToLaterSessions(input);
}

export async function restoreSeries(undo: SeriesStopUndo) {
  return seriesActions.restoreSeries(undo);
}

export async function deleteTask(id: string, courseId?: string): Promise<ActionResult> {
  return actions.deleteTask(id, courseId);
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

export async function setEventDone(id: string, date: string, done: boolean): Promise<ActionResult> {
  return actions.setEventDone(id, date, done);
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

export async function addCategory(form: FormData): Promise<ActionResult<{ category: Category }>> {
  return categoryActions.addCategory(form);
}

export async function updateCategory(id: string, form: FormData) {
  return categoryActions.updateCategory(id, form);
}

export async function moveCategory(id: string, direction: "up" | "down") {
  return categoryActions.moveCategory(id, direction);
}

export async function deleteCategory(id: string) {
  return categoryActions.deleteCategory(id);
}

export async function restoreCategory(undo: CategoryUndo) {
  return categoryActions.restoreCategory(undo);
}

const projectActions = createProjectActions(deps);

export async function calendarTask(projectId: string, taskId: string) {
  const user = await getUser();
  return user ? getCalendarTask(user.id, projectId, taskId) : null;
}

export async function calendarTasks() {
  const user = await getUser();
  return user ? getCalendarTasks(user.id) : null;
}

export async function addProject(form: FormData) {
  return projectActions.addProject(form);
}

export async function updateProject(id: string, form: FormData) {
  return projectActions.updateProject(id, form);
}

export async function moveProject(id: string, position: number) {
  return projectActions.moveProject(id, position);
}

export async function pauseProject(id: string) {
  return projectActions.pauseProject(id);
}

export async function reopenProject(id: string) {
  return projectActions.reopenProject(id);
}

export async function finishProject(id: string, choice?: OpenTaskChoice) {
  return projectActions.finishProject(id, choice);
}

export async function deleteProject(id: string, choice?: OpenTaskChoice) {
  return projectActions.deleteProject(id, choice);
}

export async function restoreProject(undo: ProjectUndo) {
  return projectActions.restoreProject(undo);
}

export async function addStage(id: string, title: string) {
  return projectActions.addStage(id, title);
}

export async function renameStage(id: string, stageId: string, title: string) {
  return projectActions.renameStage(id, stageId, title);
}

export async function moveStage(id: string, stageId: string, direction: "up" | "down") {
  return projectActions.moveStage(id, stageId, direction);
}

export async function deleteStage(id: string, stageId: string) {
  return projectActions.deleteStage(id, stageId);
}

export async function moveProjectTask(id: string, taskId: string, stageId: string | null, position: number) {
  return projectActions.moveProjectTask(id, taskId, stageId, position);
}

const checklistActions = createChecklistActions(deps);

export async function addChecklistItems(taskId: string, items: { id: string; text: string }[]) {
  return checklistActions.addChecklistItems(taskId, items);
}

export async function toggleChecklistItem(taskId: string, itemId: string, done: boolean) {
  return checklistActions.toggleChecklistItem(taskId, itemId, done);
}

export async function renameChecklistItem(taskId: string, itemId: string, text: string) {
  return checklistActions.renameChecklistItem(taskId, itemId, text);
}

export async function moveChecklistItem(taskId: string, itemId: string, direction: ChecklistDirection, overId: string) {
  return checklistActions.moveChecklistItem(taskId, itemId, direction, overId);
}

export async function deleteChecklistItem(taskId: string, itemId: string) {
  return checklistActions.deleteChecklistItem(taskId, itemId);
}

export async function restoreChecklistItem(undo: ChecklistUndo) {
  return checklistActions.restoreChecklistItem(undo);
}

export async function previewPlaylist(url: string) {
  if (!await getUser() || typeof url !== "string" || url.length > 2048) return null;
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return "missingKey";
  try {
    const { playlist } = await import("@/lib/youtube");
    return await playlist(url, key);
  } catch {
    return null;
  }
}

export async function previewUdemy(url: string) {
  if (!await getUser() || typeof url !== "string" || url.length > 2048) return null;
  const { coursePreview, UdemyError } = await import("@/lib/course-preview");
  try {
    return await coursePreview(url);
  } catch (error) {
    return error instanceof UdemyError ? error.code : "udemyFetch" as const;
  }
}

export async function changeTaskVideos(taskId: string, change: import("@/lib/task-videos").VideoChange) {
  const user = await getUser();
  if (!user) return "failed" as const;
  try {
    const { editVideos } = await import("@/lib/task-videos");
    const result = await editVideos(user.id, taskId, change, process.env.YOUTUBE_API_KEY);
    if (Array.isArray(result)) deps.revalidate();
    return result;
  } catch {
    return "failed" as const;
  }
}
