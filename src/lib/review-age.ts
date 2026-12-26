import { messagesFor } from "./i18n/messages.ts";
import type { Locale } from "./i18n/locale.ts";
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
  locale: Locale = "vi",
): ReviewAgeLabel | null {
  if (task.dueDate && task.dueDate < reviewDay) {
    return {
      kind: "overdue",
      text: messagesFor(locale).common.overdue(diffDays(task.dueDate, reviewDay)),
    };
  }
  if (task.plannedDate && task.plannedDate < reviewDay) {
    return {
      kind: "planned-past",
      text: messagesFor(locale).common.movedFrom(formatShortTaskDate(task.plannedDate, reviewDay, locale)),
    };
  }
  return null;
}
