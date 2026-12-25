import { diffDays } from "./schedule.ts";
import { formatShortTaskDate } from "./ui-dates.ts";

export type ReviewAgeLabel = {
  kind: "overdue" | "planned-past";
  text: string;
};

/**
 * Returns the calm age label for a task in the evening review:
 * - Overdue due date takes priority and counts days from dueDate.
 * - Otherwise, a past planned date reads "Dời từ DD/MM" without the word "Quá hạn".
 */
export function reviewAgeLabel(
  task: { plannedDate: string | null; dueDate: string | null },
  reviewDay: string,
): ReviewAgeLabel | null {
  if (task.dueDate && task.dueDate < reviewDay) {
    return {
      kind: "overdue",
      text: `Quá hạn ${diffDays(task.dueDate, reviewDay)} ngày`,
    };
  }
  if (task.plannedDate && task.plannedDate < reviewDay) {
    return {
      kind: "planned-past",
      text: `Dời từ ${formatShortTaskDate(task.plannedDate, reviewDay)}`,
    };
  }
  return null;
}
