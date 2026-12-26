import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventRow, Task } from "../db/schema.ts";
import {
  type TimedEntry,
  addDays,
  buildDaySchedule,
  diffDays,
  expandEventOccurrences,
  formatMinutesOfDay,
  monthGridDates,
  normalizeTime,
  occursOnDate,
  reminderAt,
  timeToMinutes,
  vietnamInstant,
} from "./schedule.ts";

function makeTask(overrides: Partial<Task> & { id: string; title?: string }): Task {
  return {
    important: null, urgent: null,
    categoryId: null, categoryUndoId: null, projectId: null, stageId: null, projectPosition: 0,
    seriesId: null, seriesDate: null,
    userId: "u1",
    title: overrides.title ?? overrides.id,
    notes: "",
    plannedDate: "2026-12-25",
    dueDate: null,
    startTime: "09:00:00",
    durationMinutes: 60,
    travelMinutes: 0,
    remindMinutes: 15,
    completedAt: null,
    checklist: [],
    createdAt: new Date("2026-12-25T00:00:00Z"),
    deletedAt: null,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<EventRow> & { id: string; title?: string }): EventRow {
  return {
    categoryId: null, categoryUndoId: null,
    userId: "u1",
    title: overrides.title ?? overrides.id,
    location: "",
    date: "2026-12-25",
    startTime: "09:00:00",
    durationMinutes: 60,
    travelMinutes: 0,
    remindMinutes: 15,
    repeatsWeekly: false,
    repeatUntil: null,
    createdAt: new Date("2026-12-25T00:00:00Z"),
    deletedAt: null,
    ...overrides,
  };
}

function taskEntry(overrides: Partial<Task> & { id: string }, date?: string, done = false): TimedEntry {
  const task = makeTask(overrides);
  return { kind: "task", task, date: date ?? task.plannedDate!, done: done || task.completedAt !== null };
}

function eventEntry(overrides: Partial<EventRow> & { id: string }, date?: string): TimedEntry {
  const event = makeEvent(overrides);
  return { kind: "event", event, date: date ?? event.date, done: false };
}

test("time and date helpers handle Vietnam instants and reminder rollback across midnight", () => {
  assert.equal(normalizeTime("09:05:00"), "09:05");
  assert.equal(normalizeTime("23:59"), "23:59");
  assert.equal(timeToMinutes("00:00"), 0);
  assert.equal(timeToMinutes("14:30:00"), 870);
  assert.deepEqual(formatMinutesOfDay(0), { time: "00:00", dayOffset: 0 });
  assert.deepEqual(formatMinutesOfDay(1440), { time: "00:00", dayOffset: 1 });
  assert.deepEqual(formatMinutesOfDay(1515), { time: "01:15", dayOffset: 1 });
  assert.deepEqual(formatMinutesOfDay(-15), { time: "23:45", dayOffset: -1 });
  assert.deepEqual(formatMinutesOfDay(-1440), { time: "00:00", dayOffset: -1 });

  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(diffDays("2026-12-30", "2027-01-02"), 3);
  assert.equal(diffDays("2027-01-02", "2026-12-30"), -3);

  assert.equal(vietnamInstant("2026-12-25", 0).toISOString(), "2026-12-24T17:00:00.000Z");
  assert.equal(vietnamInstant("2026-12-25", 14 * 60).toISOString(), "2026-12-25T07:00:00.000Z");
  assert.equal(vietnamInstant("2026-12-25", -15).toISOString(), "2026-12-24T16:45:00.000Z");

  assert.equal(reminderAt("2026-12-25", "14:00:00", 40, 15)?.toISOString(), "2026-12-25T06:05:00.000Z");
  assert.equal(reminderAt("2026-12-25", "00:15", 30, 15)?.toISOString(), "2026-12-24T16:30:00.000Z");
  assert.equal(reminderAt("2026-12-25", "14:00", 0, 0)?.toISOString(), "2026-12-25T07:00:00.000Z");
  assert.equal(reminderAt("2026-12-25", "14:00", 30, null), null);
});

test("buildDaySchedule detects overlap caused by travel and reports exact clashing interval", () => {
  const result = buildDaySchedule("2026-12-25", [
    eventEntry({ id: "e1", title: "Họp", startTime: "09:00:00", durationMinutes: 60, travelMinutes: 0 }),
    taskEntry({ id: "t1", title: "Đi khám", startTime: "10:15:00", durationMinutes: 30, travelMinutes: 30 }),
  ], null);

  assert.equal(result.timed.length, 2);
  assert.equal(result.timed[0].kind, "event");
  assert.equal(result.timed[0].leaveTime, null);
  assert.equal(result.timed[0].leavesPreviousDay, false);
  assert.deepEqual(result.timed[0].overlaps, [
    { kind: "task", id: "t1", title: "Đi khám", start: "09:45", end: "10:00", minutes: 15 },
  ]);
  assert.equal(result.timed[1].leaveTime, "09:45");
  assert.equal(result.timed[1].leavesPreviousDay, false);
  assert.deepEqual(result.timed[1].overlaps, [
    { kind: "event", id: "e1", title: "Họp", start: "09:45", end: "10:00", minutes: 15 },
  ]);
  assert.equal(result.timed[0].kind === "event" ? result.timed[0].event.startTime : "", "09:00");
  assert.equal(result.timed[1].kind === "task" ? result.timed[1].task.startTime : "", "10:15");
});

test("touching busy intervals do not overlap, including with travel and across midnight", () => {
  const result = buildDaySchedule("2026-12-25", [
    eventEntry({ id: "prev", date: "2026-12-24", startTime: "23:00", durationMinutes: 45, travelMinutes: 0 }, "2026-12-24"),
    taskEntry({ id: "early", plannedDate: "2026-12-25", startTime: "00:15", durationMinutes: 45, travelMinutes: 30 }),
    eventEntry({ id: "mid", date: "2026-12-25", startTime: "01:00", durationMinutes: 60, travelMinutes: 0 }),
    eventEntry({ id: "late", date: "2026-12-25", startTime: "23:00", durationMinutes: 60, travelMinutes: 0 }),
    taskEntry({ id: "next", plannedDate: "2026-12-26", startTime: "00:30", durationMinutes: 30, travelMinutes: 30 }),
  ], null);

  assert.deepEqual(result.timed.map((item) => item.id), ["early", "mid", "late"]);
  assert.equal(result.timed[0].leavesPreviousDay, true);
  assert.equal(result.timed[0].leaveTime, "23:45");
  assert.equal(result.timed[2].endsNextDay, true);
  assert.equal(result.timed[2].endTime, "00:00");
  for (const item of result.timed) assert.deepEqual(item.overlaps, []);
});

test("buildDaySchedule compares overlaps across midnight in both directions without leaking neighbours into totals or gaps", () => {
  const result = buildDaySchedule("2026-12-25", [
    eventEntry({ id: "prev-over", date: "2026-12-24", startTime: "23:30", durationMinutes: 60, travelMinutes: 0 }),
    taskEntry({ id: "prev-touch-travel", plannedDate: "2026-12-24", startTime: "23:00", durationMinutes: 55, travelMinutes: 0 }),
    eventEntry({ id: "morning", date: "2026-12-25", startTime: "00:15", durationMinutes: 30, travelMinutes: 30 }),
    taskEntry({ id: "night", plannedDate: "2026-12-25", startTime: "23:30", durationMinutes: 30, travelMinutes: 0 }),
    eventEntry({ id: "next-travel", date: "2026-12-26", startTime: "00:15", durationMinutes: 30, travelMinutes: 30 }),
  ], null);

  assert.deepEqual(result.timed.map((item) => item.id), ["morning", "night"]);
  assert.deepEqual(result.timed[0].overlaps, [
    { kind: "task", id: "prev-touch-travel", title: "prev-touch-travel", start: "23:45", end: "23:55", minutes: 10 },
    { kind: "event", id: "prev-over", title: "prev-over", start: "23:45", end: "00:30", minutes: 45 },
  ]);
  assert.deepEqual(result.timed[1].overlaps, [
    { kind: "event", id: "next-travel", title: "next-travel", start: "23:45", end: "00:00", minutes: 15 },
  ]);
  assert.deepEqual(result.totals, { durationMinutes: 60, travelMinutes: 30 });
  assert.deepEqual(result.gaps, [{ start: "00:45", end: "23:30", minutes: 1365 }]);
});

test("buildDaySchedule reports three overlapping items accurately (chain and mutual)", () => {
  const mutual = buildDaySchedule("2026-12-25", [
    eventEntry({ id: "a", date: "2026-12-25", startTime: "09:00", durationMinutes: 120 }),
    taskEntry({ id: "b", startTime: "09:30", durationMinutes: 60 }),
    eventEntry({ id: "c", date: "2026-12-25", startTime: "10:00", durationMinutes: 90 }),
  ], null);

  assert.deepEqual(mutual.timed[0].overlaps.map((o) => [o.id, o.start, o.end, o.minutes]), [
    ["b", "09:30", "10:30", 60],
    ["c", "10:00", "11:00", 60],
  ]);
  assert.deepEqual(mutual.timed[1].overlaps.map((o) => [o.id, o.start, o.end, o.minutes]), [
    ["a", "09:30", "10:30", 60],
    ["c", "10:00", "10:30", 30],
  ]);
  assert.deepEqual(mutual.timed[2].overlaps.map((o) => [o.id, o.start, o.end, o.minutes]), [
    ["a", "10:00", "11:00", 60],
    ["b", "10:00", "10:30", 30],
  ]);

  const chain = buildDaySchedule("2026-12-25", [
    eventEntry({ id: "long", date: "2026-12-25", startTime: "09:00", durationMinutes: 180 }),
    taskEntry({ id: "first", startTime: "09:30", durationMinutes: 30 }),
    taskEntry({ id: "second", startTime: "11:00", durationMinutes: 30 }),
  ], null);
  assert.deepEqual(chain.timed[0].overlaps.map((o) => o.id), ["first", "second"]);
  assert.deepEqual(chain.timed[1].overlaps.map((o) => o.id), ["long"]);
  assert.deepEqual(chain.timed[2].overlaps.map((o) => o.id), ["long"]);
});

test("gaps require at least 60 minutes after all earlier busy intervals end", () => {
  const result = buildDaySchedule("2026-12-25", [
    eventEntry({ id: "outer", date: "2026-12-25", startTime: "08:00", durationMinutes: 240 }),
    taskEntry({ id: "inner", startTime: "08:30", durationMinutes: 30 }),
    taskEntry({ id: "too-close", startTime: "13:14", durationMinutes: 30, travelMinutes: 15 }),
    eventEntry({ id: "exact-gap", date: "2026-12-25", startTime: "14:44", durationMinutes: 60 }),
    taskEntry({ id: "after-travel", startTime: "17:00", durationMinutes: 30, travelMinutes: 30 }),
  ], null);

  assert.deepEqual(result.gaps, [{ start: "13:44", end: "14:44", minutes: 60 }]);
  assert.deepEqual(buildDaySchedule("2026-12-25", [], null).gaps, []);
  assert.deepEqual(buildDaySchedule("2026-12-25", [taskEntry({ id: "solo", startTime: "09:00", durationMinutes: 30 })], null).gaps, []);
});

test("done timed tasks stay in timed, count in totals and gaps, never overlap, and are never next", () => {
  const doneTask = taskEntry(
    { id: "done", startTime: "09:00", durationMinutes: 60, travelMinutes: 15, completedAt: new Date("2026-12-25T03:00:00Z") },
    "2026-12-25",
    true,
  );
  const openOverlap = eventEntry({ id: "open", date: "2026-12-25", startTime: "09:15", durationMinutes: 30, travelMinutes: 0 });
  const later = eventEntry({ id: "later", date: "2026-12-25", startTime: "11:00", durationMinutes: 30, travelMinutes: 0 });

  const result = buildDaySchedule("2026-12-25", [doneTask, openOverlap, later], vietnamInstant("2026-12-25", 8 * 60));

  assert.deepEqual(result.timed.map((i) => [i.id, i.done]), [["done", true], ["open", false], ["later", false]]);
  assert.deepEqual(result.totals, { durationMinutes: 120, travelMinutes: 15 });
  assert.deepEqual(result.gaps, [{ start: "10:00", end: "11:00", minutes: 60 }]);
  for (const item of result.timed) assert.deepEqual(item.overlaps, []);
  assert.equal(result.next?.id, "open");
});

test("next picks first unfinished item before leave time, between leave and start, without travel, and across midnight", () => {
  const entries = [
    eventEntry({ id: "early", date: "2026-12-25", startTime: "00:15", durationMinutes: 30, travelMinutes: 30 }),
    taskEntry({ id: "morning", startTime: "09:00", durationMinutes: 60, travelMinutes: 30 }),
    eventEntry({ id: "desk", date: "2026-12-25", startTime: "11:00", durationMinutes: 30, travelMinutes: 0 }),
  ];

  // 00:00 on 2026-12-25: early's leave time (23:45 on 2026-12-24) already passed, start 00:15 is ahead.
  assert.deepEqual(buildDaySchedule("2026-12-25", entries, vietnamInstant("2026-12-25", 0)).next, {
    kind: "event",
    id: "early",
    title: "early",
    startTime: "00:15",
    leaveTime: "23:45",
    travelMinutes: 30,
    until: "start",
    at: vietnamInstant("2026-12-25", 15).toISOString(),
  });

  // 08:15: morning's leave time 08:30 is ahead.
  assert.deepEqual(buildDaySchedule("2026-12-25", entries, vietnamInstant("2026-12-25", 8 * 60 + 15)).next, {
    kind: "task",
    id: "morning",
    title: "morning",
    startTime: "09:00",
    leaveTime: "08:30",
    travelMinutes: 30,
    until: "leave",
    at: vietnamInstant("2026-12-25", 8 * 60 + 30).toISOString(),
  });

  // 08:30 (exactly at leave time): switch to countdown until start.
  assert.deepEqual(buildDaySchedule("2026-12-25", entries, vietnamInstant("2026-12-25", 8 * 60 + 30)).next?.until, "start");

  // 09:00 (exactly at start time): skip morning, pick desk (no travel => until start).
  assert.deepEqual(buildDaySchedule("2026-12-25", entries, vietnamInstant("2026-12-25", 9 * 60)).next, {
    kind: "event",
    id: "desk",
    title: "desk",
    startTime: "11:00",
    leaveTime: null,
    travelMinutes: 0,
    until: "start",
    at: vietnamInstant("2026-12-25", 11 * 60).toISOString(),
  });

  // Past start of all items or non-today (now === null).
  assert.equal(buildDaySchedule("2026-12-25", entries, vietnamInstant("2026-12-25", 11 * 60)).next, null);
  assert.equal(buildDaySchedule("2026-12-25", entries, null).next, null);
});

test("next picks the earliest upcoming moment to act, with ties going to the earlier start (Amendment 3)", () => {
  // Example: task at 10:00 (no travel) and appointment at 10:30 (90m travel -> leave 09:00).
  const example = [
    taskEntry({ id: "task-10", title: "Task 10:00", startTime: "10:00", durationMinutes: 30, travelMinutes: 0 }),
    eventEntry({ id: "appt-1030", title: "Appt 10:30", date: "2026-12-25", startTime: "10:30", durationMinutes: 60, travelMinutes: 90 }),
  ];

  assert.deepEqual(buildDaySchedule("2026-12-25", example, vietnamInstant("2026-12-25", 8 * 60)).next, {
    kind: "event",
    id: "appt-1030",
    title: "Appt 10:30",
    startTime: "10:30",
    leaveTime: "09:00",
    travelMinutes: 90,
    until: "leave",
    at: vietnamInstant("2026-12-25", 9 * 60).toISOString(),
  });

  // At 09:00 (exact leave time passed) and 09:15, task at 10:00 is earlier than appointment start 10:30.
  for (const minutes of [9 * 60, 9 * 60 + 15]) {
    assert.deepEqual(buildDaySchedule("2026-12-25", example, vietnamInstant("2026-12-25", minutes)).next, {
      kind: "task",
      id: "task-10",
      title: "Task 10:00",
      startTime: "10:00",
      leaveTime: null,
      travelMinutes: 0,
      until: "start",
      at: vietnamInstant("2026-12-25", 10 * 60).toISOString(),
    });
  }

  // At 10:00 (task started), appointment start at 10:30 becomes next.
  assert.deepEqual(buildDaySchedule("2026-12-25", example, vietnamInstant("2026-12-25", 10 * 60)).next, {
    kind: "event",
    id: "appt-1030",
    title: "Appt 10:30",
    startTime: "10:30",
    leaveTime: "09:00",
    travelMinutes: 90,
    until: "start",
    at: vietnamInstant("2026-12-25", 10 * 60 + 30).toISOString(),
  });

  // Tie: appointment at 10:00 (60m travel -> leave 09:00) passed before task at 09:00 (no travel -> start 09:00).
  const startVsLeaveTie = [
    eventEntry({ id: "appt-leave-09", date: "2026-12-25", startTime: "10:00", durationMinutes: 30, travelMinutes: 60 }),
    taskEntry({ id: "task-start-09", startTime: "09:00", durationMinutes: 30, travelMinutes: 0 }),
  ];
  assert.deepEqual(buildDaySchedule("2026-12-25", startVsLeaveTie, vietnamInstant("2026-12-25", 8 * 60)).next, {
    kind: "task",
    id: "task-start-09",
    title: "task-start-09",
    startTime: "09:00",
    leaveTime: null,
    travelMinutes: 0,
    until: "start",
    at: vietnamInstant("2026-12-25", 9 * 60).toISOString(),
  });

  // Tie: both leave at 09:00; earlier start (09:30 appointment) wins over later start (10:00 task).
  const leaveTie = [
    taskEntry({ id: "task-10-60", startTime: "10:00", durationMinutes: 30, travelMinutes: 60 }),
    eventEntry({ id: "appt-0930-30", date: "2026-12-25", startTime: "09:30", durationMinutes: 30, travelMinutes: 30 }),
  ];
  assert.deepEqual(buildDaySchedule("2026-12-25", leaveTie, vietnamInstant("2026-12-25", 8 * 60)).next, {
    kind: "event",
    id: "appt-0930-30",
    title: "appt-0930-30",
    startTime: "09:30",
    leaveTime: "09:00",
    travelMinutes: 30,
    until: "leave",
    at: vietnamInstant("2026-12-25", 9 * 60).toISOString(),
  });
});

test("weekly event occurrences cross month and year ends, honour inclusive repeatUntil, and skip cancellations", () => {
  const single = { date: "2026-12-29", repeatsWeekly: false, repeatUntil: null };
  assert.equal(occursOnDate(single, "2026-12-29"), true);
  assert.equal(occursOnDate(single, "2027-01-05"), false);
  assert.deepEqual(expandEventOccurrences(single, "2026-12-01", "2027-01-31"), ["2026-12-29"]);

  const acrossYear = { date: "2026-12-29", repeatsWeekly: true, repeatUntil: "2027-01-19" };
  const cancelled = new Set(["2027-01-12"]);
  assert.equal(occursOnDate(acrossYear, "2026-12-22"), false);
  assert.equal(occursOnDate(acrossYear, "2027-01-12", cancelled), false);
  assert.equal(occursOnDate(acrossYear, "2027-01-19", cancelled), true);
  assert.equal(occursOnDate(acrossYear, "2027-01-26", cancelled), false);
  assert.deepEqual(expandEventOccurrences(acrossYear, "2026-12-01", "2027-02-28", cancelled), [
    "2026-12-29",
    "2027-01-05",
    "2027-01-19",
  ]);

  const acrossMonth = { date: "2027-01-29", repeatsWeekly: true, repeatUntil: null };
  assert.deepEqual(expandEventOccurrences(acrossMonth, "2027-01-25", "2027-02-15"), [
    "2027-01-29",
    "2027-02-05",
    "2027-02-12",
  ]);

  const leapMonth = { date: "2028-02-24", repeatsWeekly: true, repeatUntil: "2028-03-09" };
  assert.deepEqual(expandEventOccurrences(leapMonth, "2028-02-01", "2028-03-31"), [
    "2028-02-24",
    "2028-03-02",
    "2028-03-09",
  ]);
});

test("monthGridDates always produces 42 consecutive Monday-to-Sunday dates across edges", () => {
  const cases: [string, string, string][] = [
    ["2026-06", "2026-06-01", "2026-07-12"], // starts Monday
    ["2026-02", "2026-01-26", "2026-03-08"], // starts Sunday
    ["2026-01", "2025-12-29", "2026-02-08"], // crosses year start
    ["2026-12", "2026-11-30", "2027-01-10"], // crosses year end
    ["2028-02", "2028-01-31", "2028-03-12"], // leap year Feb
  ];

  for (const [month, first, last] of cases) {
    const grid = monthGridDates(month);
    assert.equal(grid.length, 42);
    assert.equal(grid[0], first);
    assert.equal(grid[41], last);
    for (let i = 1; i < grid.length; i++) {
      assert.equal(diffDays(grid[i - 1], grid[i]), 1);
    }
    assert.equal(new Date(`${grid[0]}T00:00:00Z`).getUTCDay(), 1); // Monday
    assert.equal(new Date(`${grid[41]}T00:00:00Z`).getUTCDay(), 0); // Sunday
  }
});
