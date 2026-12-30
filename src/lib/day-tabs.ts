import type { DayData } from "./schedule.ts";

export type DayTab = "overview" | "schedule" | "tasks" | "done";
export function dayTabs(hasOverview: boolean, desktop = false): DayTab[] {
  return hasOverview && !desktop ? ["overview", "tasks", "schedule", "done"] : ["tasks", "schedule", "done"];
}
export function resolveDayTab(value: string | null, hasOverview: boolean, desktop = false): DayTab {
  return dayTabs(hasOverview, desktop).includes(value as DayTab) ? value as DayTab : "tasks";
}
export function dayTabContents(data: DayData) {
  const doneEvents = data.timed.filter(item => item.kind === "event" && item.done);
  const schedule = data.timed.filter(item => !item.done);
  const done = [...new Map([...data.completed, ...data.timed.flatMap(item => item.kind === "task" && item.done ? [item.task] : [])].map(task => [task.id, task])).values()];
  const overdue = data.date === data.today ? data.overdue : [];
  const tasks = [...new Map([...overdue, ...data.untimed].map(task => [task.id, task])).values()];
  // The figure counts the work of this day, so finishing something never changes the total.
  const doneOfDay = done.filter(task => { const day = task.plannedDate ?? task.dueDate; return day !== null && day <= data.date; });
  const all = new Set([...tasks, ...doneOfDay, ...schedule.flatMap(item => item.kind === "task" ? [item.task] : [])].map(task => task.id));
  return { schedule, done, doneEvents, tasks, counts: { schedule: schedule.length, tasks: tasks.length, done: done.length + doneEvents.length }, doneOfDay: doneOfDay.length, all: all.size };
}
