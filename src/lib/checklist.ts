import { and, eq, isNull } from "drizzle-orm";
import { accountWrite, type Tx } from "../db/index.ts";
import { taskSeries, tasks } from "../db/schema.ts";
import type { SeriesApply } from "./series-plan.ts";
import {
  ACTION_ERROR,
  type ActionResult,
  ValidationError,
  formatLogError,
  parseDone,
  parseTaskId,
  runDataAction,
} from "./tasks.ts";

export type ChecklistItem = { id: string; text: string; done: boolean };
export type ChecklistUndo = { taskId: string; item: ChecklistItem; index: number };
export type ChecklistDirection = "up" | "down";

export const CHECKLIST_LIMIT = 50;
export const CHECKLIST_TEXT_MAX = 200;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseChecklistId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("dataInvalid");
  }
  return value.toLowerCase();
}

export function parseChecklistText(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("checklistTextLength");
  }
  const text = value.trim().normalize();
  const length = [...text].length;
  if (length < 1 || length > CHECKLIST_TEXT_MAX) {
    throw new ValidationError("checklistTextLength");
  }
  return text;
}

export function splitChecklistLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function parseChecklistDirection(value: unknown): ChecklistDirection {
  if (value !== "up" && value !== "down") {
    throw new ValidationError("directionInvalid");
  }
  return value;
}

export function reorderChecklistItem(
  current: readonly ChecklistItem[],
  itemId: string,
  direction: ChecklistDirection,
  overId: string,
): ChecklistItem[] | null {
  const itemIdx = current.findIndex((item) => item.id === itemId);
  const overIdx = current.findIndex((item) => item.id === overId);
  if (itemIdx === -1 || overIdx === -1 || itemIdx === overIdx) return null;
  if (direction === "up" && itemIdx < overIdx) return null;
  if (direction === "down" && itemIdx > overIdx) return null;
  const next = [...current];
  const [moved] = next.splice(itemIdx, 1);
  // Up inserts at overIdx (before overId); down inserts at overIdx (after overId, since removal shifted it left).
  next.splice(overIdx, 0, moved);
  return next;
}

export function checklistProgress(items: readonly ChecklistItem[] | null | undefined): { done: number; total: number } {
  const list = Array.isArray(items) ? items : [];
  let done = 0;
  for (const item of list) {
    if (item.done) done += 1;
  }
  return { done, total: list.length };
}

export function normalizeTemplateChecklist(items: readonly ChecklistItem[] | null | undefined): ChecklistItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({ id: item.id, text: item.text, done: false }));
}

export function checklistStructureKey(items: readonly ChecklistItem[] | null | undefined): string {
  if (!Array.isArray(items)) return "[]";
  return JSON.stringify(items.map((item) => [item.id, item.text]));
}

export function mergeChecklistTemplate(
  template: readonly ChecklistItem[],
  existing: readonly ChecklistItem[] | null | undefined,
): ChecklistItem[] {
  const doneById = new Map<string, boolean>();
  if (Array.isArray(existing)) {
    for (const item of existing) {
      if (item.done) doneById.set(item.id, true);
    }
  }
  return template.map((item) => ({ id: item.id, text: item.text, done: doneById.get(item.id) ?? false }));
}

function parseAddItems(raw: unknown): { id: string; text: string }[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > CHECKLIST_LIMIT) {
    throw new ValidationError(Array.isArray(raw) && raw.length > CHECKLIST_LIMIT ? "checklistLimit" : "dataInvalid");
  }
  const seen = new Set<string>();
  const parsed: { id: string; text: string }[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") throw new ValidationError("dataInvalid");
    const id = parseChecklistId((entry as { id?: unknown }).id);
    const text = parseChecklistText((entry as { text?: unknown }).text);
    if (seen.has(id)) continue;
    seen.add(id);
    parsed.push({ id, text });
  }
  if (parsed.length === 0) throw new ValidationError("dataInvalid");
  return parsed;
}

function parseUndo(raw: unknown): ChecklistUndo {
  if (!raw || typeof raw !== "object") throw new ValidationError("undoInvalid");
  const candidate = raw as { taskId?: unknown; item?: unknown; index?: unknown };
  const taskId = parseTaskId(candidate.taskId).toLowerCase();
  if (!candidate.item || typeof candidate.item !== "object") throw new ValidationError("undoInvalid");
  const itemRaw = candidate.item as { id?: unknown; text?: unknown; done?: unknown };
  const item: ChecklistItem = {
    id: parseChecklistId(itemRaw.id),
    text: parseChecklistText(itemRaw.text),
    done: parseDone(itemRaw.done),
  };
  if (typeof candidate.index !== "number" || !Number.isInteger(candidate.index) || candidate.index < 0) {
    throw new ValidationError("undoInvalid");
  }
  return { taskId, item, index: candidate.index };
}

async function lockOwnTask(tx: Tx, userId: string, taskId: string) {
  const [row] = await tx
    .select({ id: tasks.id, seriesId: tasks.seriesId, checklist: tasks.checklist })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId), isNull(tasks.deletedAt)))
    .for("update");
  if (!row) throw new ValidationError("taskChanged");
  return row;
}

async function seriesApplyIfActive(
  tx: Tx,
  userId: string,
  taskId: string,
  seriesId: string | null,
): Promise<SeriesApply | undefined> {
  if (!seriesId) return undefined;
  const [active] = await tx
    .select({ id: taskSeries.id })
    .from(taskSeries)
    .where(and(eq(taskSeries.id, seriesId), eq(taskSeries.userId, userId), isNull(taskSeries.stoppedAt)));
  if (!active) return undefined;
  return { taskId, seriesId: active.id, fields: ["checklist"] };
}

export function createChecklistActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
}) {
  function run<P, T>(action: string, parse: () => P, fallbackError: typeof ACTION_ERROR.save | typeof ACTION_ERROR.update | typeof ACTION_ERROR.delete, write: (tx: Tx, userId: string, parsed: P) => Promise<T>): Promise<ActionResult<T>> {
    return runDataAction({
      parse,
      getUser: deps.getUser,
      fallbackError,
      onError: (error) => console.error(formatLogError(action, error)),
      run: async ({ id: userId }, parsed) => {
        const result = await accountWrite(userId, (tx) => write(tx, userId, parsed));
        deps.revalidate();
        return result;
      },
    });
  }

  return {
    addChecklistItems(taskId: string, items: { id: string; text: string }[]) {
      return run(
        "addChecklistItems",
        () => ({ taskId: parseTaskId(taskId).toLowerCase(), items: parseAddItems(items) }),
        ACTION_ERROR.save,
        async (tx, userId, parsed): Promise<{ items: ChecklistItem[]; seriesApply?: SeriesApply }> => {
          const row = await lockOwnTask(tx, userId, parsed.taskId);
          const current = Array.isArray(row.checklist) ? row.checklist : [];
          const existingIds = new Set(current.map((item) => item.id));
          const toAdd = parsed.items
            .filter((item) => !existingIds.has(item.id))
            .map((item) => ({ id: item.id, text: item.text, done: false }));
          if (toAdd.length === 0) return { items: current };
          if (current.length + toAdd.length > CHECKLIST_LIMIT) {
            throw new ValidationError("checklistLimit");
          }
          const next = [...current, ...toAdd];
          await tx.update(tasks).set({ checklist: next }).where(eq(tasks.id, row.id));
          const seriesApply = await seriesApplyIfActive(tx, userId, row.id, row.seriesId);
          return seriesApply ? { items: next, seriesApply } : { items: next };
        },
      );
    },

    toggleChecklistItem(taskId: string, itemId: string, done: boolean) {
      return run(
        "toggleChecklistItem",
        () => ({ taskId: parseTaskId(taskId).toLowerCase(), itemId: parseChecklistId(itemId), done: parseDone(done) }),
        ACTION_ERROR.update,
        async (tx, userId, parsed): Promise<{ items: ChecklistItem[] }> => {
          const row = await lockOwnTask(tx, userId, parsed.taskId);
          const current = Array.isArray(row.checklist) ? row.checklist : [];
          const index = current.findIndex((item) => item.id === parsed.itemId);
          if (index === -1 || current[index].done === parsed.done) return { items: current };
          const next = current.map((item, i) => (i === index ? { ...item, done: parsed.done } : item));
          await tx.update(tasks).set({ checklist: next }).where(eq(tasks.id, row.id));
          return { items: next };
        },
      );
    },

    renameChecklistItem(taskId: string, itemId: string, text: string) {
      return run(
        "renameChecklistItem",
        () => ({ taskId: parseTaskId(taskId).toLowerCase(), itemId: parseChecklistId(itemId), text: parseChecklistText(text) }),
        ACTION_ERROR.update,
        async (tx, userId, parsed): Promise<{ items: ChecklistItem[]; seriesApply?: SeriesApply }> => {
          const row = await lockOwnTask(tx, userId, parsed.taskId);
          const current = Array.isArray(row.checklist) ? row.checklist : [];
          const index = current.findIndex((item) => item.id === parsed.itemId);
          if (index === -1 || current[index].text === parsed.text) return { items: current };
          const next = current.map((item, i) => (i === index ? { ...item, text: parsed.text } : item));
          await tx.update(tasks).set({ checklist: next }).where(eq(tasks.id, row.id));
          const seriesApply = await seriesApplyIfActive(tx, userId, row.id, row.seriesId);
          return seriesApply ? { items: next, seriesApply } : { items: next };
        },
      );
    },

    moveChecklistItem(taskId: string, itemId: string, direction: ChecklistDirection, overId: string) {
      return run(
        "moveChecklistItem",
        () => ({
          taskId: parseTaskId(taskId).toLowerCase(),
          itemId: parseChecklistId(itemId),
          direction: parseChecklistDirection(direction),
          overId: parseChecklistId(overId),
        }),
        ACTION_ERROR.update,
        async (tx, userId, parsed): Promise<{ items: ChecklistItem[]; seriesApply?: SeriesApply }> => {
          const row = await lockOwnTask(tx, userId, parsed.taskId);
          const current = Array.isArray(row.checklist) ? row.checklist : [];
          const next = reorderChecklistItem(current, parsed.itemId, parsed.direction, parsed.overId);
          if (!next) return { items: current };
          await tx.update(tasks).set({ checklist: next }).where(eq(tasks.id, row.id));
          const seriesApply = await seriesApplyIfActive(tx, userId, row.id, row.seriesId);
          return seriesApply ? { items: next, seriesApply } : { items: next };
        },
      );
    },

    deleteChecklistItem(taskId: string, itemId: string) {
      return run(
        "deleteChecklistItem",
        () => ({ taskId: parseTaskId(taskId).toLowerCase(), itemId: parseChecklistId(itemId) }),
        ACTION_ERROR.delete,
        async (tx, userId, parsed): Promise<{ items: ChecklistItem[]; undo?: ChecklistUndo; seriesApply?: SeriesApply }> => {
          const row = await lockOwnTask(tx, userId, parsed.taskId);
          const current = Array.isArray(row.checklist) ? row.checklist : [];
          const index = current.findIndex((item) => item.id === parsed.itemId);
          if (index === -1) return { items: current };
          const removed = current[index];
          const next = current.filter((_, i) => i !== index);
          await tx.update(tasks).set({ checklist: next }).where(eq(tasks.id, row.id));
          const seriesApply = await seriesApplyIfActive(tx, userId, row.id, row.seriesId);
          return {
            items: next,
            undo: { taskId: row.id, item: removed, index },
            ...(seriesApply && { seriesApply }),
          };
        },
      );
    },

    restoreChecklistItem(undo: ChecklistUndo) {
      return run(
        "restoreChecklistItem",
        () => parseUndo(undo),
        ACTION_ERROR.save,
        async (tx, userId, parsed): Promise<{ items: ChecklistItem[]; seriesApply?: SeriesApply }> => {
          const row = await lockOwnTask(tx, userId, parsed.taskId);
          const current = Array.isArray(row.checklist) ? row.checklist : [];
          if (current.some((item) => item.id === parsed.item.id)) return { items: current };
          if (current.length >= CHECKLIST_LIMIT) {
            throw new ValidationError("checklistLimit");
          }
          const insertAt = Math.min(Math.max(0, parsed.index), current.length);
          const next = [...current.slice(0, insertAt), parsed.item, ...current.slice(insertAt)];
          await tx.update(tasks).set({ checklist: next }).where(eq(tasks.id, row.id));
          const seriesApply = await seriesApplyIfActive(tx, userId, row.id, row.seriesId);
          return seriesApply ? { items: next, seriesApply } : { items: next };
        },
      );
    },
  };
}
