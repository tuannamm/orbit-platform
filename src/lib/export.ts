import { and, asc, eq, isNull } from "drizzle-orm";
import { eventCancellations, eventCompletions, events, taskFiles, taskSeries, tasks, projects, projectStages } from "../db/schema.ts";
import { formatLogError } from "./tasks.ts";

function vietnamMoment(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "longOffset",
  }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)!.value;
  const offset = get("timeZoneName").replace("GMT", "") || "+00:00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}.${String(date.getUTCMilliseconds()).padStart(3, "0")}${offset}`;
}

export async function exportData(userId: string, now = new Date()) {
  const { db } = await import("../db/index.ts");
  const { projectColumns } = await import("./projects.ts");
  const { getCategories } = await import("./categories.ts");
  return db.transaction(async tx => {
    const taskRows = await tx.select({
      projectId: tasks.projectId, stageId: tasks.stageId, projectPosition: tasks.projectPosition,
      seriesId: tasks.seriesId, seriesDate: tasks.seriesDate,
      id: tasks.id, categoryId: tasks.categoryId, title: tasks.title, notes: tasks.notes, plannedDate: tasks.plannedDate,
      dueDate: tasks.dueDate, startTime: tasks.startTime, durationMinutes: tasks.durationMinutes, videoSeconds: tasks.videoSeconds,
      important: tasks.important, urgent: tasks.urgent,
      travelMinutes: tasks.travelMinutes, remindMinutes: tasks.remindMinutes,
      checklist: tasks.checklist, videos: tasks.videos,
      completedAt: tasks.completedAt, createdAt: tasks.createdAt,
    }).from(tasks).where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt)));
    const owned = and(eq(projects.userId, userId), isNull(projects.deletedAt));
    const projectRows = await tx.select(projectColumns).from(projects).where(owned);
    const visible = new Set(projectRows.map(row => row.id));
    for (const task of taskRows) {
      if (task.projectId && !visible.has(task.projectId)) {
        task.projectId = task.stageId = null;
        task.projectPosition = 0;
      }
    }
    const seriesRows = await tx.select({
      id: taskSeries.id, startDate: taskSeries.startDate, title: taskSeries.title, notes: taskSeries.notes,
      categoryId: taskSeries.categoryId, projectId: taskSeries.projectId, stageId: taskSeries.stageId,
      startTime: taskSeries.startTime, durationMinutes: taskSeries.durationMinutes, travelMinutes: taskSeries.travelMinutes,
      remindMinutes: taskSeries.remindMinutes, important: taskSeries.important, urgent: taskSeries.urgent,
      checklist: taskSeries.checklist,
      createdUntil: taskSeries.createdUntil, stoppedAt: taskSeries.stoppedAt, createdAt: taskSeries.createdAt,
    }).from(taskSeries).where(eq(taskSeries.userId, userId));
    for (const series of seriesRows) {
      if (series.projectId && !visible.has(series.projectId)) {
        series.projectId = series.stageId = null;
      }
    }
    const stages = await tx.select({ stage: projectStages }).from(projectStages)
      .innerJoin(projects, eq(projectStages.projectId, projects.id)).where(owned);
    const eventRows = await tx.select({
      id: events.id, categoryId: events.categoryId, title: events.title, location: events.location, date: events.date,
      startTime: events.startTime, durationMinutes: events.durationMinutes, travelMinutes: events.travelMinutes,
      remindMinutes: events.remindMinutes, repeatsWeekly: events.repeatsWeekly, repeatUntil: events.repeatUntil,
      createdAt: events.createdAt,
    }).from(events).where(and(eq(events.userId, userId), isNull(events.deletedAt)));
    async function eventDates(table: typeof eventCancellations | typeof eventCompletions) {
      const rows = await tx.select({ eventId: table.eventId, date: table.date })
        .from(table).innerJoin(events, eq(table.eventId, events.id))
        .where(and(eq(events.userId, userId), isNull(events.deletedAt)));
      const byEvent = new Map<string, string[]>();
      for (const row of rows) {
        const dates = byEvent.get(row.eventId) ?? [];
        dates.push(row.date);
        byEvent.set(row.eventId, dates);
      }
      return byEvent;
    }
    const cancelled = await eventDates(eventCancellations);
    const completed = await eventDates(eventCompletions);
    const fileRows = await tx.select({
      taskId: taskFiles.taskId, name: taskFiles.name, type: taskFiles.type, size: taskFiles.size,
    }).from(taskFiles)
      .innerJoin(tasks, and(eq(tasks.id, taskFiles.taskId), eq(tasks.userId, taskFiles.userId)))
      .where(and(eq(taskFiles.userId, userId), eq(taskFiles.status, "ready"), isNull(taskFiles.deletedAt), isNull(tasks.deletedAt)))
      .orderBy(asc(taskFiles.position), asc(taskFiles.createdAt), asc(taskFiles.id));
    const filesByTask = new Map<string, { name: string; type: string; size: number }[]>();
    for (const file of fileRows) {
      const list = filesByTask.get(file.taskId) ?? [];
      list.push({ name: file.name, type: file.type, size: file.size });
      filesByTask.set(file.taskId, list);
    }
    return {
      projects: projectRows.map(row => ({ ...row, createdAt: vietnamMoment(row.createdAt),
        statusChangedAt: vietnamMoment(row.statusChangedAt), completedAt: row.completedAt && vietnamMoment(row.completedAt) })),
      stages: stages.map(row => row.stage),
      formatVersion: 4,
      filesIncluded: false,
      filesNote: "Attached file contents are not included in this export; each task lists only its file metadata (name, type, size).",
      categories: await getCategories(userId, tx), exportedAt: vietnamMoment(now),
      taskSeries: seriesRows.map(row => ({ ...row, createdAt: vietnamMoment(row.createdAt), stoppedAt: row.stoppedAt ? vietnamMoment(row.stoppedAt) : null })),
      tasks: taskRows.map(row => ({ ...row, files: filesByTask.get(row.id) ?? [], createdAt: vietnamMoment(row.createdAt), completedAt: row.completedAt ? vietnamMoment(row.completedAt) : null })),
      events: eventRows.map(row => ({ ...row, createdAt: vietnamMoment(row.createdAt), cancelledDates: (cancelled.get(row.id) ?? []).sort(), completedDates: (completed.get(row.id) ?? []).sort() })),
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function exportResponse(getUser: () => Promise<{ id: string } | null | undefined>, load = exportData) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const user = await getUser();
    if (!user) return new Response("Unauthorized", { status: 401, headers });
    const data = await load(user.id);
    const filename = `orbit-${data.exportedAt.slice(0, 10)}.json`;
    return new Response(JSON.stringify(data, null, 2), { headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"` } });
  } catch (error) {
    console.error(formatLogError("export", error));
    return new Response("Export failed", { status: 500, headers });
  }
}

export async function exportLingoData(userId: string, now = new Date()) {
  const { db } = await import("../db/index.ts");
  const { lingoEntries, lingoEntryWords, lingoWords } = await import("../db/schema.ts");
  return db.transaction(async tx => {
    const words = await tx.select().from(lingoWords).where(eq(lingoWords.userId, userId));
    const entries = await tx.select().from(lingoEntries).where(eq(lingoEntries.userId, userId));
    const links = await tx.select().from(lingoEntryWords).where(eq(lingoEntryWords.userId, userId));
    return { formatVersion: 2, exportedAt: vietnamMoment(now),
      words: words.map(({ userId, createdAt, updatedAt, ...word }) => { void userId; void createdAt; void updatedAt; return word; }),
      entries: entries.map(({ userId, ...entry }) => { void userId; return { ...entry, wordIds: links.filter(link => link.entryId === entry.id).map(link => link.wordId) }; }) };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function exportLingoResponse(getUser: () => Promise<{ id: string } | null | undefined>) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const user = await getUser();
    if (!user) return new Response("Unauthorized", { status: 401, headers });
    const data = await exportLingoData(user.id);
    return new Response(JSON.stringify(data, null, 2), { headers: { ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="orbit-lingo-${data.exportedAt.slice(0, 10)}.json"` } });
  } catch (error) {
    console.error(formatLogError("export.lingo", error));
    return new Response("Export failed", { status: 500, headers });
  }
}
