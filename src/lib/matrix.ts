import { addDays } from "./schedule.ts";

export const QUADRANTS = ["doNow", "schedule", "quick", "drop"] as const;
export type Quadrant = typeof QUADRANTS[number];
export type MatrixSelection = Quadrant | "unsorted";
export function quadrantPriority(key: MatrixSelection) {
  if (key === "unsorted") return { important: null, urgent: null };
  return { important: key === "doNow" || key === "schedule", urgent: key === "doNow" || key === "quick" };
}

type Priority = { important: boolean | null; urgent: boolean | null; dueDate: string | null };

/** One rule for the server, editor, and matrix. Unsorted never means unimportant. */
export function taskPriority(task: Priority, today: string) {
  const automaticUrgent = task.dueDate !== null && task.dueDate <= addDays(today, 2);
  const urgent = task.urgent ?? automaticUrgent;
  const quadrant: MatrixSelection = task.important === null ? "unsorted"
    : task.important ? urgent ? "doNow" : "schedule" : urgent ? "quick" : "drop";
  return { automaticUrgent, urgent, quadrant };
}

export function urgencyOverride(urgent: boolean | null, dueDate: string | null, today: string) {
  return urgent === taskPriority({ important: null, urgent: null, dueDate }, today).urgent ? null : urgent;
}

export function isTodayTask(task: { plannedDate: string | null; dueDate: string | null }, today: string) {
  const day = task.plannedDate ?? task.dueDate;
  return day !== null && day <= today;
}

export function compareMatrixTasks(
  a: { dueDate: string | null; plannedDate: string | null; startTime: string | null; createdAt: Date; id: string },
  b: typeof a,
) {
  return (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
    (a.plannedDate ?? "9999").localeCompare(b.plannedDate ?? "9999") ||
    (a.startTime ?? "99").localeCompare(b.startTime ?? "99") ||
    +new Date(a.createdAt) - +new Date(b.createdAt) || a.id.localeCompare(b.id);
}

export function matrixTodayOnly(scope: string | null) {
  return scope !== "all";
}
