import type { Task } from "@/db/schema";
import type {
  Decision,
  TaskUndo,
  UrgentInput,
  UrgentPreview,
  UrgentUndo,
} from "@/lib/review";
import type { DayData } from "@/lib/schedule";
import type { ActionResult } from "@/lib/tasks";

export type { Decision, TaskUndo, UrgentInput, UrgentPreview, UrgentUndo };

export type ReviewData = {
  reviewDay: string;
  nextDay: string;
  tasks: Task[];
};

export type PlanningData = {
  day: DayData;
  inbox: Task[];
};

export type ReviewActions = {
  decideTask: (id: string, decision: Decision) => Promise<ActionResult<{ undo: TaskUndo }>>;
  undoDecision: (undo: TaskUndo) => Promise<ActionResult>;
  updateTask: (id: string, form: FormData) => Promise<ActionResult>;
};

export type UrgentActions = {
  previewUrgent: (durationMinutes: number) => Promise<ActionResult<UrgentPreview>>;
  addUrgent: (input: UrgentInput) => Promise<ActionResult<{ undo: UrgentUndo | null }>>;
  undoUrgent: (undo: UrgentUndo) => Promise<ActionResult>;
  addTask: (form: FormData) => Promise<ActionResult>;
};

export const ACTION_TIMEOUT_MS = 10_000;
export const TIMEOUT_ERROR = "Kết nối quá lâu. Hãy kiểm tra mạng và thử lại.";

export type TimeoutResult<T> =
  | { timedOut: false; value: T }
  | { timedOut: true };

/**
 * Races an async action against a timeout so a hanging database never traps
 * the user in a disabled "Đang lưu…" state. Swallows late rejections.
 */
export async function raceWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs = ACTION_TIMEOUT_MS,
): Promise<TimeoutResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const safe = promise.then(
    (value): TimeoutResult<T> => ({ timedOut: false, value }),
  );
  // Prevent unhandled rejection if the server answers after timeout already returned.
  safe.catch(() => {});
  const timeoutPromise = new Promise<{ timedOut: true }>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  });
  try {
    return await Promise.race([safe, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
