import type { DayData } from "./schedule.ts";

export type DayTab = "overview" | "schedule" | "tasks" | "done";
export function dayTabs(isToday: boolean, desktop = false): DayTab[] {
  return isToday && !desktop ? ["overview", "schedule", "tasks", "done"] : ["schedule", "tasks", "done"];
}
export function resolveDayTab(value: string | null, isToday: boolean, datedLink = false, desktop = false): DayTab {
  return dayTabs(isToday, desktop).includes(value as DayTab) ? value as DayTab : isToday && !datedLink && !desktop ? "overview" : "schedule";
}
export function dayTabContents(data: DayData) {
  const schedule = data.timed.filter(item => !item.done);
  const done = [...new Map([...data.completed, ...data.timed.flatMap(item => item.kind === "task" && item.done ? [item.task] : [])].map(task => [task.id, task])).values()];
  const overdue = data.date === data.today ? data.overdue : [];
  const tasks = [...new Map([...overdue, ...data.untimed].map(task => [task.id, task])).values()];
  const all = new Set([...data.untimed, ...done, ...schedule.flatMap(item => item.kind === "task" ? [item.task] : [])].map(task => task.id));
  return { schedule, done, tasks, counts: { schedule: schedule.length, tasks: tasks.length, done: done.length }, all: all.size };
}
