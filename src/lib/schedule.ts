import type { EventRow, Task } from "../db/schema.ts";

export const MINUTES_PER_DAY = 1440;
export const GAP_MIN_MINUTES = 60;
const DAY_MS = 86_400_000;
const VIETNAM_OFFSET_MS = 7 * 3_600_000;

export type Overlap = {
  kind: "task" | "event";
  id: string;
  title: string;
  start: string;
  end: string;
  minutes: number;
};

export type TimedItem = {
  kind: "task" | "event";
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  endsNextDay: boolean;
  durationMinutes: number;
  travelMinutes: number;
  leaveTime: string | null;
  leavesPreviousDay: boolean;
  done: boolean;
  overlaps: Overlap[];
} & ({ kind: "task"; task: Task } | { kind: "event"; event: EventRow });

export type Gap = { start: string; end: string; minutes: number };

export type Next = {
  projectId?: string | null;
  projectName?: string | null;
  kind: "task" | "event";
  id: string;
  title: string;
  startTime: string;
  leaveTime: string | null;
  travelMinutes: number;
  until: "leave" | "start";
  at: string;
};

export type DayData = {
  date: string;
  today: string;
  timed: TimedItem[];
  untimed: Task[];
  overdue: Task[];
  completed: Task[];
  totals: { durationMinutes: number; travelMinutes: number };
  gaps: Gap[];
  next: Next | null;
};

export type TimedEntry = ({ kind: "task"; task: Task } | { kind: "event"; event: EventRow }) & {
  date: string;
  done: boolean;
};

export function normalizeTime(value: string): string {
  return value.slice(0, 5);
}

export function timeToMinutes(value: string): number {
  const [hours, minutes] = normalizeTime(value).split(":").map(Number);
  return hours * 60 + minutes;
}

export function formatMinutesOfDay(totalMinutes: number): { time: string; dayOffset: number } {
  const dayOffset = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const minuteOfDay = totalMinutes - dayOffset * MINUTES_PER_DAY;
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const mm = String(minuteOfDay % 60).padStart(2, "0");
  return { time: `${hh}:${mm}`, dayOffset };
}

function dateToUtcMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function utcMsToDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return utcMsToDate(dateToUtcMs(date) + days * DAY_MS);
}

export function diffDays(fromDate: string, toDate: string): number {
  return Math.round((dateToUtcMs(toDate) - dateToUtcMs(fromDate)) / DAY_MS);
}

export function monthGridDates(month: string): string[] {
  const firstOfMonth = `${month}-01`;
  const utcDay = new Date(dateToUtcMs(firstOfMonth)).getUTCDay();
  const daysFromMonday = (utcDay + 6) % 7;
  const start = addDays(firstOfMonth, -daysFromMonday);
  return Array.from({ length: 42 }, (_, index) => addDays(start, index));
}

export function vietnamInstant(date: string, minutesFromMidnight: number): Date {
  return new Date(dateToUtcMs(date) + minutesFromMidnight * 60_000 - VIETNAM_OFFSET_MS);
}

export function reminderAt(
  date: string,
  startTime: string,
  travelMinutes: number,
  remindMinutes: number | null,
): Date | null {
  if (remindMinutes === null) return null;
  return vietnamInstant(date, timeToMinutes(startTime) - travelMinutes - remindMinutes);
}

type EventScheduleShape = Pick<EventRow, "date" | "repeatsWeekly" | "repeatUntil">;

export function occursOnDate(
  event: EventScheduleShape,
  date: string,
  cancelledDates?: ReadonlySet<string>,
): boolean {
  if (date < event.date) return false;
  if (cancelledDates?.has(date)) return false;
  if (!event.repeatsWeekly) return date === event.date;
  if (event.repeatUntil && date > event.repeatUntil) return false;
  return diffDays(event.date, date) % 7 === 0;
}

export function expandEventOccurrences(
  event: EventScheduleShape,
  rangeStart: string,
  rangeEnd: string,
  cancelledDates?: ReadonlySet<string>,
): string[] {
  if (rangeEnd < event.date || rangeStart > rangeEnd) return [];
  if (!event.repeatsWeekly) {
    return event.date >= rangeStart && event.date <= rangeEnd && !cancelledDates?.has(event.date)
      ? [event.date]
      : [];
  }
  const effectiveEnd = event.repeatUntil && event.repeatUntil < rangeEnd ? event.repeatUntil : rangeEnd;
  if (effectiveEnd < event.date) return [];
  let cursor = event.date;
  if (cursor < rangeStart) {
    const weeksToSkip = Math.ceil(diffDays(cursor, rangeStart) / 7);
    cursor = addDays(cursor, weeksToSkip * 7);
  }
  const dates: string[] = [];
  while (cursor <= effectiveEnd) {
    if (!cancelledDates?.has(cursor)) dates.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return dates;
}

type ScheduledRecord = {
  entry: TimedEntry;
  kind: "task" | "event";
  id: string;
  title: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  travelMinutes: number;
  done: boolean;
  startMin: number;
  leaveMin: number;
  endMin: number;
};

function toScheduledRecord(targetDate: string, entry: TimedEntry): ScheduledRecord | null {
  const dayShift = diffDays(targetDate, entry.date) * MINUTES_PER_DAY;
  if (entry.kind === "task") {
    if (!entry.task.startTime || entry.task.durationMinutes === null) return null;
    const startTime = normalizeTime(entry.task.startTime);
    const startMin = dayShift + timeToMinutes(startTime);
    const durationMinutes = entry.task.durationMinutes;
    const travelMinutes = entry.task.travelMinutes;
    return {
      entry: { kind: "task", date: entry.date, done: entry.done, task: { ...entry.task, startTime } },
      kind: "task",
      id: entry.task.id,
      title: entry.task.title,
      date: entry.date,
      startTime,
      durationMinutes,
      travelMinutes,
      done: entry.done,
      startMin,
      leaveMin: startMin - travelMinutes,
      endMin: startMin + durationMinutes,
    };
  }
  const startTime = normalizeTime(entry.event.startTime);
  const startMin = dayShift + timeToMinutes(startTime);
  const durationMinutes = entry.event.durationMinutes;
  const travelMinutes = entry.event.travelMinutes;
  return {
    entry: { kind: "event", date: entry.date, done: entry.done, event: { ...entry.event, startTime } },
    kind: "event",
    id: entry.event.id,
    title: entry.event.title,
    date: entry.date,
    startTime,
    durationMinutes,
    travelMinutes,
    done: entry.done,
    startMin,
    leaveMin: startMin - travelMinutes,
    endMin: startMin + durationMinutes,
  };
}

function compareRecords(a: ScheduledRecord, b: ScheduledRecord): number {
  return (
    a.startMin - b.startMin ||
    a.leaveMin - b.leaveMin ||
    a.endMin - b.endMin ||
    (a.kind === b.kind ? 0 : a.kind === "event" ? -1 : 1) ||
    a.id.localeCompare(b.id)
  );
}

export function buildDaySchedule(
  date: string,
  entries: TimedEntry[],
  now: Date | null,
): {
  timed: TimedItem[];
  totals: { durationMinutes: number; travelMinutes: number };
  gaps: Gap[];
  next: Next | null;
} {
  const allRecords = entries
    .map((entry) => toScheduledRecord(date, entry))
    .filter((record): record is ScheduledRecord => record !== null)
    .sort(compareRecords);

  const dayRecords = allRecords.filter((record) => record.date === date);

  const timed: TimedItem[] = dayRecords.map((record) => {
    const overlaps: Overlap[] = [];
    if (!record.done) {
      for (const other of allRecords) {
        if (other === record || other.done) continue;
        const clashStart = Math.max(record.leaveMin, other.leaveMin);
        const clashEnd = Math.min(record.endMin, other.endMin);
        if (clashStart < clashEnd) {
          overlaps.push({
            kind: other.kind,
            id: other.id,
            title: other.title,
            start: formatMinutesOfDay(clashStart).time,
            end: formatMinutesOfDay(clashEnd).time,
            minutes: clashEnd - clashStart,
          });
        }
      }
    }

    const end = formatMinutesOfDay(record.endMin);
    const leave = record.travelMinutes > 0 ? formatMinutesOfDay(record.leaveMin) : null;
    const base = {
      id: record.id,
      title: record.title,
      date: record.date,
      startTime: record.startTime,
      endTime: end.time,
      endsNextDay: end.dayOffset > 0,
      durationMinutes: record.durationMinutes,
      travelMinutes: record.travelMinutes,
      leaveTime: leave ? leave.time : null,
      leavesPreviousDay: leave !== null && leave.dayOffset < 0,
      done: record.done,
      overlaps,
    };

    return record.entry.kind === "task"
      ? { ...base, kind: "task" as const, task: record.entry.task }
      : { ...base, kind: "event" as const, event: record.entry.event };
  });

  const totals = dayRecords.reduce(
    (acc, record) => ({
      durationMinutes: acc.durationMinutes + record.durationMinutes,
      travelMinutes: acc.travelMinutes + record.travelMinutes,
    }),
    { durationMinutes: 0, travelMinutes: 0 },
  );

  const gaps: Gap[] = [];
  const intervals = dayRecords
    .map((record) => ({ start: record.leaveMin, end: record.endMin }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (intervals.length > 1) {
    let horizonEnd = intervals[0].end;
    for (let i = 1; i < intervals.length; i++) {
      const interval = intervals[i];
      const gapMinutes = interval.start - horizonEnd;
      if (gapMinutes >= GAP_MIN_MINUTES) {
        gaps.push({
          start: formatMinutesOfDay(horizonEnd).time,
          end: formatMinutesOfDay(interval.start).time,
          minutes: gapMinutes,
        });
      }
      if (interval.end > horizonEnd) horizonEnd = interval.end;
    }
  }

  let next: Next | null = null;
  if (now !== null) {
    const nowMs = now.getTime();
    let bestMomentMs = Number.POSITIVE_INFINITY;
    for (const record of dayRecords) {
      if (record.done) continue;
      const startInstant = vietnamInstant(date, record.startMin);
      if (startInstant.getTime() <= nowMs) continue;
      const leaveInstant = record.travelMinutes > 0 ? vietnamInstant(date, record.leaveMin) : null;
      const waitForLeave = leaveInstant !== null && leaveInstant.getTime() > nowMs;
      const momentInstant = waitForLeave ? leaveInstant : startInstant;
      const momentMs = momentInstant.getTime();
      // dayRecords is sorted by startMin ascending, so strict < keeps the earlier start on ties.
      if (momentMs < bestMomentMs) {
        bestMomentMs = momentMs;
        next = {
          ...(record.entry.kind === "task" && record.entry.task.projectName && { projectId: record.entry.task.projectId, projectName: record.entry.task.projectName }),
          kind: record.kind,
          id: record.id,
          title: record.title,
          startTime: record.startTime,
          leaveTime: record.travelMinutes > 0 ? formatMinutesOfDay(record.leaveMin).time : null,
          travelMinutes: record.travelMinutes,
          until: waitForLeave ? "leave" : "start",
          at: momentInstant.toISOString(),
        };
      }
    }
  }

  return { timed, totals, gaps, next };
}
