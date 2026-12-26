import type { Task } from "../db/schema.ts";
import { addDays, diffDays, normalizeTime } from "./schedule.ts";

export const SERIES_WEEKS = 12;
export const SERIES_HORIZON_DAYS = SERIES_WEEKS * 7;

export const TEMPLATE_FIELDS = [
  "title",
  "notes",
  "categoryId",
  "projectId",
  "stageId",
  "startTime",
  "durationMinutes",
  "travelMinutes",
  "remindMinutes",
  "important",
  "urgent",
  "checklist",
] as const;

export type SeriesTemplateField = typeof TEMPLATE_FIELDS[number];
export type SeriesApply = { taskId: string; seriesId: string; fields: SeriesTemplateField[] };
export type SeriesStopUndo = { id: string; version: string };

export type TemplateShape = {
  title: string;
  notes: string;
  categoryId: string | null;
  projectId: string | null;
  stageId: string | null;
  startTime: string | null;
  durationMinutes: number | null;
  travelMinutes: number;
  remindMinutes: number | null;
  important: boolean | null;
  urgent: boolean | null;
  checklist?: { id: string; text: string; done: boolean }[];
};

export function seriesHorizon(today: string): string {
  return addDays(today, SERIES_HORIZON_DAYS);
}

export function nextSeriesDates(startDate: string, fromDate: string, untilDate: string): string[] {
  if (untilDate < startDate || untilDate < fromDate) return [];
  let cursor = startDate;
  if (cursor < fromDate) {
    const weeksToSkip = Math.ceil(diffDays(cursor, fromDate) / 7);
    cursor = addDays(cursor, weeksToSkip * 7);
  }
  const dates: string[] = [];
  while (cursor <= untilDate) {
    dates.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return dates;
}

export function normSeriesField<K extends SeriesTemplateField>(field: K, value: TemplateShape[K]): TemplateShape[K] {
  if (field === "startTime") {
    return (typeof value === "string" ? normalizeTime(value) : null) as TemplateShape[K];
  }
  return value;
}

export function changedTemplateFields(before: TemplateShape, after: TemplateShape): SeriesTemplateField[] {
  const changed: SeriesTemplateField[] = [];
  for (const field of TEMPLATE_FIELDS) {
    if (field === "checklist") continue;
    if (normSeriesField(field, before[field]) !== normSeriesField(field, after[field])) {
      changed.push(field);
    }
  }
  return changed;
}

type CollapsibleTask = Pick<Task, "id" | "seriesId" | "seriesDate" | "plannedDate" | "dueDate" | "startTime" | "completedAt">;

function compareNextOpen(a: CollapsibleTask, b: CollapsibleTask): number {
  return (
    (a.plannedDate ?? "9999").localeCompare(b.plannedDate ?? "9999") ||
    (a.startTime ?? "99").localeCompare(b.startTime ?? "99") ||
    (a.seriesDate ?? "9999").localeCompare(b.seriesDate ?? "9999") ||
    a.id.localeCompare(b.id)
  );
}

export function collapseSeriesTasks<T extends CollapsibleTask>(rows: T[], today: string): T[] {
  const nextBySeries = new Map<string, T>();
  for (const row of rows) {
    if (!row.seriesId || row.completedAt !== null) continue;
    if (row.plannedDate === null || row.plannedDate < today) continue;
    const current = nextBySeries.get(row.seriesId);
    if (!current || compareNextOpen(row, current) < 0) {
      nextBySeries.set(row.seriesId, row);
    }
  }
  return rows.filter((row) => {
    if (!row.seriesId || row.completedAt !== null) return true;
    const effective = row.plannedDate ?? row.dueDate;
    if (effective !== null && effective < today) return true;
    if (row.plannedDate === null) return true;
    return nextBySeries.get(row.seriesId)?.id === row.id;
  });
}

export function countsInProjectProgress(
  task: Pick<Task, "seriesId" | "plannedDate" | "seriesDate">,
  today: string,
): boolean {
  if (!task.seriesId) return true;
  const day = task.plannedDate ?? task.seriesDate;
  return day === null || day <= today;
}
