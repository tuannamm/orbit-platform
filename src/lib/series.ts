import { and, eq, gt, isNull, lt, max, ne, sql } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { projects, projectStages as stages, taskSeries, tasks, type Task, type TaskSeries } from "../db/schema.ts";
import { checkCategory } from "./categories.ts";
import { PURGING_TASK_SENTINEL } from "./files.ts";
import { runReminderAction } from "./reminders.ts";
import { addDays, normalizeTime } from "./schedule.ts";
import {
  TEMPLATE_FIELDS,
  nextSeriesDates,
  normSeriesField as normField,
  seriesHorizon,
  type SeriesApply,
  type SeriesStopUndo,
  type SeriesTemplateField,
} from "./series-plan.ts";
export {
  SERIES_WEEKS,
  SERIES_HORIZON_DAYS,
  TEMPLATE_FIELDS,
  seriesHorizon,
  nextSeriesDates,
  changedTemplateFields,
  collapseSeriesTasks,
  countsInProjectProgress,
  type SeriesTemplateField,
  type SeriesApply,
  type SeriesStopUndo,
} from "./series-plan.ts";
import {
  checklistStructureKey,
  mergeChecklistTemplate,
  normalizeTemplateChecklist,
} from "./checklist.ts";
import {
  ACTION_ERROR,
  ValidationError,
  formatLogError,
  localDate,
  parseProjectId,
  parseTaskId,
  validateTaskEstimate,
  type TaskValues,
} from "./tasks.ts";

async function nextProjectPosition(tx: Tx, projectId: string | null, stageId: string | null): Promise<number> {
  if (!projectId) return 0;
  const [last] = await tx
    .select({ position: max(tasks.projectPosition) })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), stageId ? eq(tasks.stageId, stageId) : isNull(tasks.stageId)));
  return (last.position ?? -1) + 1;
}

export async function insertSessions(
  tx: Tx,
  userId: string,
  series: TaskSeries,
  dates: string[],
): Promise<string[]> {
  if (dates.length === 0) return [];
  const basePosition = await nextProjectPosition(tx, series.projectId, series.stageId);
  const inserted = await tx
    .insert(tasks)
    .values(
      dates.map((date, index) => ({
        userId,
        seriesId: series.id,
        seriesDate: date,
        plannedDate: date,
        dueDate: null,
        title: series.title,
        notes: series.notes,
        categoryId: series.categoryId,
        projectId: series.projectId,
        stageId: series.stageId,
        projectPosition: series.projectId ? basePosition + index : 0,
        startTime: series.startTime,
        durationMinutes: series.durationMinutes,
        travelMinutes: series.travelMinutes,
        remindMinutes: series.remindMinutes,
        important: series.important,
        urgent: series.urgent,
        checklist: normalizeTemplateChecklist(series.checklist),
      })),
    )
    .onConflictDoNothing({ target: [tasks.seriesId, tasks.seriesDate] })
    .returning({ id: tasks.id });
  return inserted.map((row) => row.id);
}

export async function enableSeries(
  tx: Tx,
  userId: string,
  task: Task,
  nextValues: Omit<TaskValues, "repeatsWeekly"> & { projectPosition?: number },
  today: string,
): Promise<{ seriesId: string; createdIds: string[] }> {
  if (!nextValues.plannedDate) {
    throw new ValidationError("repeatPlannedDateRequired");
  }
  const plannedDate = nextValues.plannedDate;
  const baseHorizon = seriesHorizon(today);
  const horizon = baseHorizon > plannedDate ? baseHorizon : plannedDate;
  const [series] = await tx
    .insert(taskSeries)
    .values({
      userId,
      startDate: plannedDate,
      createdUntil: horizon,
      title: nextValues.title,
      notes: nextValues.notes,
      categoryId: nextValues.categoryId !== undefined ? nextValues.categoryId : task.categoryId,
      projectId: nextValues.projectId !== undefined ? nextValues.projectId : task.projectId,
      stageId: nextValues.stageId !== undefined ? nextValues.stageId : task.stageId,
      startTime: nextValues.startTime ? normalizeTime(nextValues.startTime) : null,
      durationMinutes: nextValues.durationMinutes,
      travelMinutes: nextValues.travelMinutes,
      remindMinutes: nextValues.remindMinutes,
      important: nextValues.important !== undefined ? nextValues.important : task.important,
      urgent: nextValues.urgent !== undefined ? nextValues.urgent : task.urgent,
      checklist: normalizeTemplateChecklist(task.checklist),
    })
    .returning();

  await tx
    .update(tasks)
    .set({
      ...nextValues,
      ...(nextValues.categoryId !== undefined && nextValues.categoryId !== task.categoryId ? { categoryUndoId: null } : {}),
      seriesId: series.id,
      seriesDate: plannedDate,
    })
    .where(and(eq(tasks.id, task.id), eq(tasks.userId, userId), isNull(tasks.deletedAt)));

  const dayAfterStart = addDays(plannedDate, 1);
  const fromDate = dayAfterStart > today ? dayAfterStart : today;
  const futureDates = nextSeriesDates(plannedDate, fromDate, horizon);
  const createdIds = await insertSessions(tx, userId, series, futureDates);
  return { seriesId: series.id, createdIds };
}

const version = sql<string>`xmin::text`;

export async function stopSeries(
  tx: Tx,
  userId: string,
  series: TaskSeries,
  task: Task,
  nextValues: Omit<TaskValues, "repeatsWeekly"> & { projectPosition?: number; categoryUndoId?: null },
  at: Date,
): Promise<{ undo: SeriesStopUndo }> {
  const anchor = task.seriesDate ?? task.plannedDate;
  if (!anchor) throw new ValidationError("dataInvalid");
  await tx
    .update(tasks)
    .set({
      ...nextValues,
      seriesId: null,
      seriesDate: null,
    })
    .where(and(eq(tasks.id, task.id), eq(tasks.userId, userId), isNull(tasks.deletedAt)));

  const deletedRows = await tx
    .update(tasks)
    .set({ deletedAt: at })
    .where(
      and(
        eq(tasks.userId, userId),
        eq(tasks.seriesId, series.id),
        isNull(tasks.deletedAt),
        isNull(tasks.completedAt),
        ne(tasks.id, task.id),
        gt(tasks.seriesDate, anchor),
      ),
    )
    .returning({ id: tasks.id });

  const [updated] = await tx
    .update(taskSeries)
    .set({
      stoppedAt: at,
      undo: { taskId: task.id, taskSeriesDate: anchor, deletedIds: deletedRows.map((row) => row.id) },
    })
    .where(and(eq(taskSeries.id, series.id), eq(taskSeries.userId, userId)))
    .returning({ id: taskSeries.id, version });

  return { undo: updated };
}

export async function extendSeriesTx(tx: Tx, userId: string, today: string): Promise<string[]> {
  const horizon = seriesHorizon(today);
  const rows = await tx
    .select()
    .from(taskSeries)
    .where(and(eq(taskSeries.userId, userId), isNull(taskSeries.stoppedAt), lt(taskSeries.createdUntil, horizon)))
    .for("update");
  const createdIds: string[] = [];
  for (const row of rows) {
    const dayAfterCreated = addDays(row.createdUntil, 1);
    const fromDate = dayAfterCreated > today ? dayAfterCreated : today;
    const dates = nextSeriesDates(row.startDate, fromDate, horizon);
    createdIds.push(...(await insertSessions(tx, userId, row, dates)));
    await tx
      .update(taskSeries)
      .set({ createdUntil: horizon })
      .where(eq(taskSeries.id, row.id));
  }
  return createdIds;
}

export async function extendSeriesForUser(userId: string, now = new Date()): Promise<string[]> {
  const today = localDate(now);
  const horizon = seriesHorizon(today);
  const [needed] = await db
    .select({ id: taskSeries.id })
    .from(taskSeries)
    .where(and(eq(taskSeries.userId, userId), isNull(taskSeries.stoppedAt), lt(taskSeries.createdUntil, horizon)))
    .limit(1);
  if (!needed) return [];
  return accountWrite(userId, (tx) => extendSeriesTx(tx, userId, today));
}

export function usersNeedingSeriesExtension(now = new Date()): Promise<{ id: string }[]> {
  const horizon = seriesHorizon(localDate(now));
  return db
    .selectDistinct({ id: taskSeries.userId })
    .from(taskSeries)
    .where(and(isNull(taskSeries.stoppedAt), lt(taskSeries.createdUntil, horizon)));
}

function parseVersion(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) throw new ValidationError("undoInvalid");
  return value;
}

function parseApplyInput(input: SeriesApply): { taskId: string; seriesId: string; fields: SeriesTemplateField[] } {
  const taskId = parseTaskId(input?.taskId).toLowerCase();
  const seriesId = parseTaskId(input?.seriesId).toLowerCase();
  if (!Array.isArray(input?.fields) || input.fields.length === 0) throw new ValidationError("patchEmpty");
  const valid = new Set<string>(TEMPLATE_FIELDS);
  const seen = new Set<SeriesTemplateField>();
  for (const field of input.fields) {
    if (typeof field !== "string" || !valid.has(field)) throw new ValidationError("dataInvalid");
    seen.add(field as SeriesTemplateField);
  }
  return { taskId, seriesId, fields: [...seen] };
}

function parseStopUndo(undo: SeriesStopUndo): SeriesStopUndo {
  return { id: parseTaskId(undo?.id).toLowerCase(), version: parseVersion(undo?.version) };
}

async function lockActiveProject(tx: Tx, userId: string, projectId: string) {
  const valid = parseProjectId(projectId);
  if (!valid) throw new ValidationError("projectInvalid");
  const [project] = await tx
    .select({ id: projects.id, course: projects.course })
    .from(projects)
    .where(and(eq(projects.id, valid), eq(projects.userId, userId), isNull(projects.deletedAt)))
    .for("update");
  if (!project) throw new ValidationError("projectInvalid");
  return project;
}

async function checkStageInProject(tx: Tx, projectId: string, stageId: string) {
  const valid = parseProjectId(stageId);
  if (!valid) throw new ValidationError("projectInvalid");
  const [stage] = await tx
    .select({ id: stages.id })
    .from(stages)
    .where(and(eq(stages.id, valid), eq(stages.projectId, projectId)));
  if (!stage) throw new ValidationError("projectInvalid");
}

function logError(action: string) {
  return (error: unknown) => {
    console.error(formatLogError(action, error));
  };
}

export function createSeriesActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());

  return {
    applyToLaterSessions(input: SeriesApply) {
      return runReminderAction({
        now,
        parse: () => parseApplyInput(input),
        getUser: deps.getUser,
        fallbackError: ACTION_ERROR.update,
        onSuccess: deps.revalidate,
        onError: logError("applyToLaterSessions"),
        mutate: async (user, parsed) =>
          accountWrite(user.id, async (tx) => {
            const [source] = await tx
              .select()
              .from(tasks)
              .where(
                and(
                  eq(tasks.id, parsed.taskId),
                  eq(tasks.userId, user.id),
                  eq(tasks.seriesId, parsed.seriesId),
                  isNull(tasks.deletedAt),
                ),
              );
            if (!source || !source.seriesDate) return false;

            const fieldSet = new Set(parsed.fields);
            // Match lock order: account -> categories -> projects -> task_series -> tasks.
            if (fieldSet.has("categoryId")) {
              await checkCategory(tx, user.id, source.categoryId);
            }
            let targetIsCourse = false;
            if ((fieldSet.has("projectId") || fieldSet.has("stageId")) && source.projectId) {
              targetIsCourse = (await lockActiveProject(tx, user.id, source.projectId)).course;
              if (source.stageId) await checkStageInProject(tx, source.projectId, source.stageId);
            }

            const [series] = await tx
              .select()
              .from(taskSeries)
              .where(and(eq(taskSeries.id, parsed.seriesId), eq(taskSeries.userId, user.id), isNull(taskSeries.stoppedAt)))
              .for("update");
            if (!series) throw new ValidationError("seriesNotFound");

            if (fieldSet.has("durationMinutes")) {
              if (source.durationMinutes === null) throw new ValidationError("estimateRequired");
              if (source.durationMinutes !== series.durationMinutes) {
                validateTaskEstimate(source.durationMinutes);
              }
            }

            const templatePatch: Partial<typeof taskSeries.$inferInsert> = {};
            for (const field of parsed.fields) {
              const nextValue = normField(field, source[field]);
              if (field === "projectId") {
                templatePatch.projectId = source.projectId;
                templatePatch.stageId = source.projectId ? source.stageId : null;
              } else if (field === "stageId") {
                if (source.projectId && source.projectId === (templatePatch.projectId !== undefined ? templatePatch.projectId : series.projectId)) {
                  templatePatch.stageId = source.stageId;
                }
              } else if (field === "categoryId") {
                templatePatch.categoryId = source.categoryId;
                templatePatch.categoryUndoId = null;
              } else if (field === "checklist") {
                templatePatch.checklist = normalizeTemplateChecklist(source.checklist);
              } else {
                Object.assign(templatePatch, { [field]: nextValue });
              }
            }

            const nextTemplateStart = templatePatch.startTime !== undefined ? templatePatch.startTime : series.startTime;
            const nextTemplateDuration =
              templatePatch.durationMinutes !== undefined ? templatePatch.durationMinutes : series.durationMinutes;
            if (nextTemplateStart && nextTemplateDuration === null) {
              if (source.durationMinutes !== null) {
                templatePatch.durationMinutes = source.durationMinutes;
              } else {
                templatePatch.startTime = null;
              }
            }

            const nextDurationValue =
              templatePatch.durationMinutes !== undefined ? templatePatch.durationMinutes : series.durationMinutes;

            if (Object.keys(templatePatch).length > 0) {
              await tx.update(taskSeries).set(templatePatch).where(eq(taskSeries.id, series.id));
            }

            const laterRows = await tx
              .select()
              .from(tasks)
              .where(
                and(
                  eq(tasks.userId, user.id),
                  eq(tasks.seriesId, series.id),
                  isNull(tasks.deletedAt),
                  isNull(tasks.completedAt),
                  ne(tasks.id, source.id),
                  gt(tasks.seriesDate, source.seriesDate),
                ),
              )
              .for("update");

            const rescheduleIds: string[] = [];
            for (const row of laterRows) {
              const patch: Partial<typeof tasks.$inferInsert> = {};
              const rowProjectMatchesOld = row.projectId === series.projectId;
              const rowStageMatchesOld = row.stageId === series.stageId;

              for (const field of parsed.fields) {
                if (field === "projectId") {
                  if (rowProjectMatchesOld) {
                    const targetProjectId = source.projectId;
                    const targetStageId = source.projectId ? source.stageId : null;
                    if (row.projectId !== targetProjectId || row.stageId !== targetStageId) {
                      patch.projectId = targetProjectId;
                      if (targetIsCourse) patch.dueDate = null;
                      patch.stageId = targetStageId;
                      patch.projectPosition = await nextProjectPosition(tx, targetProjectId, targetStageId);
                    }
                  }
                  continue;
                }
                if (field === "stageId") {
                  if (
                    patch.projectId === undefined &&
                    row.projectId === source.projectId &&
                    rowStageMatchesOld &&
                    row.stageId !== source.stageId
                  ) {
                    patch.stageId = source.stageId;
                    patch.projectPosition = await nextProjectPosition(tx, source.projectId, source.stageId);
                  }
                  continue;
                }

                if (field === "checklist") {
                  const oldKey = checklistStructureKey(series.checklist);
                  const rowKey = checklistStructureKey(row.checklist);
                  const nextTemplate = normalizeTemplateChecklist(source.checklist);
                  const newKey = checklistStructureKey(nextTemplate);
                  if (rowKey === oldKey && rowKey !== newKey) {
                    patch.checklist = mergeChecklistTemplate(nextTemplate, row.checklist);
                  }
                  continue;
                }
                const oldVal = normField(field, series[field]);
                const rowVal = normField(field, row[field]);
                const newVal = normField(field, source[field]);
                if (rowVal !== oldVal || rowVal === newVal) continue;

                if (field === "startTime") {
                  if (newVal !== null && row.plannedDate === null) continue;
                  patch.startTime = typeof newVal === "string" ? newVal : null;
                } else if (field === "categoryId") {
                  patch.categoryId = source.categoryId;
                  patch.categoryUndoId = null;
                } else {
                  Object.assign(patch, { [field]: newVal });
                }
              }

              const effectiveStart = patch.startTime !== undefined ? patch.startTime : row.startTime;
              const effectiveDuration =
                patch.durationMinutes !== undefined ? patch.durationMinutes : row.durationMinutes;
              if (row.plannedDate === null && effectiveStart !== null) {
                patch.startTime = null;
              } else if (effectiveStart !== null && effectiveDuration === null) {
                if (patch.startTime !== undefined && nextDurationValue !== null) {
                  patch.durationMinutes = nextDurationValue;
                } else if (patch.durationMinutes === null && row.durationMinutes !== null) {
                  delete patch.durationMinutes;
                } else {
                  patch.startTime = null;
                }
              }

              if (Object.keys(patch).length === 0) continue;
              await tx.update(tasks).set(patch).where(eq(tasks.id, row.id));
              if (
                (patch.startTime !== undefined && normField("startTime", patch.startTime ?? null) !== normField("startTime", row.startTime)) ||
                (patch.travelMinutes !== undefined && patch.travelMinutes !== row.travelMinutes) ||
                (patch.remindMinutes !== undefined && patch.remindMinutes !== row.remindMinutes)
              ) {
                rescheduleIds.push(row.id);
              }
            }

            return rescheduleIds.length ? { kind: "tasks" as const, ids: rescheduleIds } : true;
          }),
      });
    },

    restoreSeries(undo: SeriesStopUndo) {
      return runReminderAction({
        now,
        parse: () => parseStopUndo(undo),
        getUser: deps.getUser,
        fallbackError: ACTION_ERROR.update,
        onSuccess: deps.revalidate,
        onError: logError("restoreSeries"),
        mutate: async (user, parsed) =>
          accountWrite(user.id, async (tx) => {
            const [row] = await tx
              .select({
                id: taskSeries.id,
                stoppedAt: taskSeries.stoppedAt,
                undo: taskSeries.undo,
                version,
              })
              .from(taskSeries)
              .where(and(eq(taskSeries.id, parsed.id), eq(taskSeries.userId, user.id)))
              .for("update");
            const saved = row?.undo;
            if (!row || !row.stoppedAt || !saved || row.version !== parsed.version) {
              throw new ValidationError("undoStale");
            }

            const [restoredTask] = await tx
              .update(tasks)
              .set({ seriesId: row.id, seriesDate: saved.taskSeriesDate })
              .where(
                and(
                  eq(tasks.userId, user.id),
                  eq(tasks.id, saved.taskId),
                  isNull(tasks.deletedAt),
                  isNull(tasks.seriesId),
                  eq(version, row.version),
                ),
              )
              .returning({ id: tasks.id });
            if (!restoredTask) throw new ValidationError("undoStale");

            const restoredIds: string[] = [restoredTask.id];
            for (const deletedId of saved.deletedIds) {
              const [restored] = await tx
                .update(tasks)
                .set({ deletedAt: null })
                .where(
                  and(
                    eq(tasks.userId, user.id),
                    eq(tasks.id, deletedId),
                    eq(tasks.seriesId, row.id),
                    gt(tasks.deletedAt, PURGING_TASK_SENTINEL),
                    eq(version, row.version),
                  ),
                )
                .returning({ id: tasks.id });
              if (restored) restoredIds.push(restored.id);
            }

            await tx
              .update(taskSeries)
              .set({ stoppedAt: null, undo: null })
              .where(eq(taskSeries.id, row.id));

            return restoredIds.length ? { kind: "tasks" as const, ids: restoredIds } : true;
          }),
      });
    },
  };
}
