import { clock } from "./course.ts";
import type { Gap, TimedItem } from "./schedule.ts";

export type TaskFormSnapshot = {
  title: string;
  notes: string;
  plannedDate: string;
  dueDate: string;
  startTime: string;
  durationMinutes: string;
  travelMinutes: string;
  remindMinutes: string;
};

export type EventFormSnapshot = {
  title: string;
  location: string;
  date: string;
  startTime: string;
  durationMinutes: string;
  travelMinutes: string;
  remindMinutes: string;
  repeatsWeekly: string;
  repeatUntil: string;
};

export function taskSnapshotFromItem(task: {
  title: string;
  notes: string;
  plannedDate: string | null;
  dueDate: string | null;
  startTime: string | null;
  videoSeconds?: number | null;
  durationMinutes: number | null;
  travelMinutes: number | null;
  remindMinutes: number | null;
}): TaskFormSnapshot {
  return {
    title: task.title,
    notes: task.notes,
    plannedDate: task.plannedDate ?? "",
    dueDate: task.dueDate ?? "",
    startTime: task.startTime ? task.startTime.slice(0, 5) : "",
    durationMinutes: task.videoSeconds ? clock(task.videoSeconds) : task.durationMinutes ? String(task.durationMinutes) : "",
    travelMinutes: String(task.travelMinutes ?? 0),
    remindMinutes: task.remindMinutes === null ? "" : String(task.remindMinutes),
  };
}

export function eventSnapshotFromItem(
  event: {
    title: string;
    location: string;
    date: string | null;
    startTime: string | null;
    durationMinutes: number | null;
    travelMinutes: number | null;
    remindMinutes: number | null;
    repeatsWeekly: boolean | null;
    repeatUntil: string | null;
  },
  initialDate: string,
): EventFormSnapshot {
  return {
    title: event.title,
    location: event.location,
    date: event.date ?? initialDate,
    startTime: event.startTime ? event.startTime.slice(0, 5) : "09:00",
    durationMinutes: String(event.durationMinutes ?? 60),
    travelMinutes: String(event.travelMinutes ?? 0),
    remindMinutes: event.remindMinutes === null ? "" : String(event.remindMinutes),
    repeatsWeekly: event.repeatsWeekly ? "true" : "",
    repeatUntil: event.repeatUntil ?? "",
  };
}

/**
 * Returns only changed event fields for Amendment 4.
 * Sends all three of (date, repeatsWeekly, repeatUntil) if any one changes.
 */
export function buildEventUpdateFields(
  initial: EventFormSnapshot,
  next: EventFormSnapshot,
): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  if (next.title !== initial.title) entries.push(["title", next.title]);
  if (next.location !== initial.location) entries.push(["location", next.location]);
  if (next.startTime !== initial.startTime) entries.push(["startTime", next.startTime]);
  if (next.durationMinutes !== initial.durationMinutes) {
    entries.push(["durationMinutes", next.durationMinutes]);
  }
  if (next.travelMinutes !== initial.travelMinutes) {
    entries.push(["travelMinutes", next.travelMinutes]);
  }
  if (next.remindMinutes !== initial.remindMinutes) {
    entries.push(["remindMinutes", next.remindMinutes]);
  }
  if (
    next.date !== initial.date ||
    next.repeatsWeekly !== initial.repeatsWeekly ||
    next.repeatUntil !== initial.repeatUntil
  ) {
    entries.push(["date", next.date]);
    entries.push(["repeatsWeekly", next.repeatsWeekly]);
    entries.push(["repeatUntil", next.repeatUntil]);
  }
  return entries;
}

/**
 * Returns only changed task fields for Amendment 4.
 * Preserves estimated duration even when startTime is empty (BRD T9).
 * Sends all three of (plannedDate, startTime, durationMinutes) if any one changes.
 */
export function buildTaskUpdateFields(
  initial: TaskFormSnapshot,
  next: TaskFormSnapshot,
): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  if (next.title !== initial.title) entries.push(["title", next.title]);
  if (next.notes !== initial.notes) entries.push(["notes", next.notes]);
  if (next.dueDate !== initial.dueDate) entries.push(["dueDate", next.dueDate]);
  if (next.travelMinutes !== initial.travelMinutes) entries.push(["travelMinutes", next.travelMinutes]);
  if (next.remindMinutes !== initial.remindMinutes) entries.push(["remindMinutes", next.remindMinutes]);

  if (
    next.plannedDate !== initial.plannedDate ||
    next.startTime !== initial.startTime ||
    next.durationMinutes !== initial.durationMinutes
  ) {
    entries.push(["plannedDate", next.plannedDate]);
    entries.push(["startTime", next.startTime]);
    entries.push(["durationMinutes", next.durationMinutes]);
  }
  return entries;
}

export type TimelineEntryRow =
  | { kind: "leave"; key: string; sortMinutes: number; item: TimedItem }
  | { kind: "start"; key: string; sortMinutes: number; item: TimedItem }
  | { kind: "gap"; key: string; sortMinutes: number; gap: Gap };

function hhmmToMinutes(value: string): number {
  const [h, m] = value.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

/**
 * Flattens leave rows, start rows, and gaps independently sorted by their real moment
 * relative to 00:00 of the viewed day (negative minutes for previous-day leave).
 */
export function mergeTimelineRows(timed: TimedItem[], gaps: Gap[]): TimelineEntryRow[] {
  const rows: TimelineEntryRow[] = [];
  for (const item of timed) {
    const startMin = hhmmToMinutes(item.startTime);
    if (item.leaveTime) {
      const leaveMin = hhmmToMinutes(item.leaveTime) - (item.leavesPreviousDay ? 1440 : 0);
      rows.push({
        kind: "leave",
        key: `leave-${item.kind}-${item.id}-${item.date}-${item.startTime}`,
        sortMinutes: leaveMin,
        item,
      });
    }
    rows.push({
      kind: "start",
      key: `start-${item.kind}-${item.id}-${item.date}-${item.startTime}`,
      sortMinutes: startMin,
      item,
    });
  }
  for (const gap of gaps) {
    rows.push({
      kind: "gap",
      key: `gap-${gap.start}-${gap.end}`,
      sortMinutes: hhmmToMinutes(gap.start),
      gap,
    });
  }
  rows.sort((a, b) => {
    if (a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
    const rank = { gap: 0, leave: 1, start: 2 };
    return rank[a.kind] - rank[b.kind];
  });
  return rows;
}

export function buildTaskProjectUpdateFields(
  initial: { projectId: string | null; stageId: string | null },
  next: { projectId: string | null; stageId: string | null },
): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  if (next.projectId !== initial.projectId) entries.push(["projectId", next.projectId ?? ""]);
  if (next.stageId !== initial.stageId || next.projectId !== initial.projectId) entries.push(["stageId", next.stageId ?? ""]);
  return entries;
}
