import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { regularProgress, quietProjects, taskColumns, type Project } from "./projects.ts";
import { db } from "../db/index.ts";
import { projects, projectStages, tasks, type Task } from "../db/schema.ts";
import { getRange, type CalendarItem } from "./calendar.ts";
import { getDay } from "./day.ts";
import { addDays, timeToMinutes, vietnamInstant, type Next } from "./schedule.ts";
import { localDate } from "./tasks.ts";

export type CategoryTime = { categoryId: string | null; doneMinutes: number; totalMinutes: number };

// Five largest categories, the rest summed as "other", and uncategorized always on its own row.
export function topCategories(rows: CategoryTime[]): CategoryTime[] {
  const sorted = rows.filter(row => row.totalMinutes > 0).sort((a, b) => b.totalMinutes - a.totalMinutes);
  const named = sorted.filter(row => row.categoryId !== null);
  const top = named.slice(0, 5);
  if (named.length > 5) top.push(named.slice(5).reduce((sum, row) => ({ categoryId: "other",
    doneMinutes: sum.doneMinutes + row.doneMinutes, totalMinutes: sum.totalMinutes + row.totalMinutes }),
    { categoryId: "other", doneMinutes: 0, totalMinutes: 0 }));
  return [...top, ...sorted.filter(row => row.categoryId === null)];
}

function courseProgress(userId: string) {
  return db.select({
    id: projects.id, name: projects.name, status: projects.status,
    total: sql<number>`count(${tasks.id})::int`,
    done: sql<number>`count(${tasks.completedAt})::int`,
    totalSeconds: sql<number>`coalesce(sum(${tasks.videoSeconds}), 0)`.mapWith(Number),
    remainingSeconds: sql<number>`coalesce(sum(${tasks.videoSeconds}) filter (where ${tasks.completedAt} is null), 0)`.mapWith(Number),
    nextTitle: sql<string | null>`(array_agg(${tasks.title} order by ${projectStages.position}, ${tasks.projectPosition},
      ${tasks.createdAt}, ${tasks.id}) filter (where ${tasks.completedAt} is null))[1]`,
  }).from(projects)
    .leftJoin(tasks, and(eq(tasks.projectId, projects.id), eq(tasks.userId, userId), isNull(tasks.deletedAt), isNotNull(tasks.videoSeconds)))
    .leftJoin(projectStages, eq(tasks.stageId, projectStages.id))
    .where(and(eq(projects.userId, userId), eq(projects.course, true), isNull(projects.deletedAt)))
    .groupBy(projects.id)
    .orderBy(sql`case ${projects.status} when 'active' then 0 when 'paused' then 1 else 2 end`, projects.position, projects.id);
}

export type Overview = {
  projects: Awaited<ReturnType<typeof regularProgress>>;
  courses: Awaited<ReturnType<typeof courseProgress>>;
  today: string; next: Next | null; openToday: number; doneToday: number; overlapsToday: number;
  upcoming: CalendarItem[];
  load: { date: string; minutes: number; taskCount: number; courseSeconds: number }[];
  week: { from: string; to: string; doneTasks: number; minutesByCategory: CategoryTime[] };
  attention: { quietProjects: Project[]; overdueCount: number; overdue: Task[]; oldInboxCount: number; oldInbox: Task[] };
};

export async function getOverview(userId: string, now = new Date()): Promise<Overview> {
  const today = localDate(now);
  const from = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
  const to = addDays(from, 6);
  const active = and(eq(tasks.userId, userId), isNull(tasks.deletedAt));
  const [day, items, old, quiet, courses, regular] = await Promise.all([
    getDay(userId, today, now),
    getRange(userId, from, addDays(today, 6)),
    db.select({ task: taskColumns, total: sql<number>`count(*) over ()::int` }).from(tasks)
      .where(and(active, isNull(tasks.completedAt), isNull(tasks.plannedDate), isNull(tasks.projectId),
        lt(tasks.createdAt, new Date(now.getTime() - 7 * 86400000))))
      .orderBy(tasks.createdAt, tasks.id).limit(5),
    quietProjects(userId, today),
    courseProgress(userId),
    regularProgress(userId, today),
  ]);

  const byCategory = new Map<string | null, CategoryTime>();
  function credit(categoryId: string | null, duration: number, done: boolean) {
    const row = byCategory.get(categoryId) ?? { categoryId, doneMinutes: 0, totalMinutes: 0 };
    row.totalMinutes += duration;
    if (done) row.doneMinutes += duration;
    byCategory.set(categoryId, row);
  }
  let doneTasks = 0;
  const load = Array.from({ length: 7 }, (_, i) => ({ date: addDays(today, i), minutes: 0, taskCount: 0, courseSeconds: 0 }));
  const upcoming: CalendarItem[] = [];
  const courseIds = new Set(courses.map(course => course.id));
  for (const item of items) {
    // A completed task's date is its completion day, so each item counts once, in one week.
    if (item.kind === "task" && item.date <= to) {
      if (item.done) doneTasks++;
      if (item.task.durationMinutes) credit(item.categoryId, item.task.durationMinutes, item.done);
    }
    const slot = load.find(slot => slot.date === item.date);
    if (item.kind === "task") {
      if (!slot) continue;
      const task = item.task;
      slot.taskCount++;
      // A task finished on a different date no longer occupies its planned time.
      if (task.plannedDate !== item.date) continue;
      if (task.videoSeconds || (task.projectId && courseIds.has(task.projectId))) {
        slot.courseSeconds += task.videoSeconds ?? (task.durationMinutes ?? 0) * 60;
      } else {
        slot.minutes += (task.durationMinutes ?? 0) + task.travelMinutes;
      }
    } else if (item.startTime && item.durationMinutes) {
      if (slot) slot.minutes += item.durationMinutes + item.event.travelMinutes;
      const ended = vietnamInstant(item.date, timeToMinutes(item.startTime) + item.durationMinutes) <= now;
      if (item.date <= to) credit(item.categoryId, item.durationMinutes, ended);
      if (slot && !ended && upcoming.length < 10) upcoming.push(item);
    }
  }
  return {
    today, courses, projects: regular, next: day.next, load, upcoming,
    openToday: day.untimed.length + day.timed.filter(item => item.kind === "task" && !item.done).length,
    doneToday: day.completed.length + day.timed.filter(item => item.done).length,
    overlapsToday: day.timed.filter(item => item.overlaps.length).length,
    week: { from, to, doneTasks, minutesByCategory: [...byCategory.values()] },
    attention: {
      quietProjects: quiet,
      overdueCount: day.overdue.length, overdue: day.overdue.slice(0, 5),
      oldInboxCount: old[0]?.total ?? 0, oldInbox: old.map(row => row.task),
    },
  };
}
