import assert from "node:assert/strict";
import { test } from "node:test";
import { localDate } from "./tasks.ts";
import {
  SERIES_HORIZON_DAYS,
  changedTemplateFields,
  collapseSeriesTasks,
  countsInProjectProgress,
  nextSeriesDates,
  seriesHorizon,
} from "./series.ts";

test("series dates span 12 weeks across year change, leap year, and moved session anchor", () => {
  assert.equal(SERIES_HORIZON_DAYS, 84);
  assert.equal(seriesHorizon("2026-12-26"), "2027-03-20");

  // Starting Tuesday 2026-12-29 across the 2026->2027 year boundary.
  const tuesdays = nextSeriesDates("2026-12-29", "2026-12-29", seriesHorizon("2026-12-26"));
  assert.equal(tuesdays.length, 12);
  assert.equal(tuesdays[0], "2026-12-29");
  assert.equal(tuesdays[1], "2027-01-05");
  assert.equal(tuesdays.at(-1), "2027-03-16");

  // Leap year 2028-02-29 stays on Tuesdays.
  const leap = nextSeriesDates("2028-02-22", "2028-02-22", "2028-03-14");
  assert.deepEqual(leap, ["2028-02-22", "2028-02-29", "2028-03-07", "2028-03-14"]);

  // Past start_date anchors the weekday without backfilling past sessions.
  const futureOnly = nextSeriesDates("2026-12-01", "2026-12-26", "2027-01-12");
  assert.deepEqual(futureOnly, ["2026-12-29", "2027-01-05", "2027-01-12"]);

  // Empty range when untilDate precedes startDate or fromDate.
  assert.deepEqual(nextSeriesDates("2027-01-05", "2027-01-05", "2027-01-04"), []);
  assert.deepEqual(nextSeriesDates("2026-12-29", "2027-01-10", "2027-01-05"), []);
});

test("Vietnam midnight selects the right local day for the 12-week horizon", () => {
  const beforeMidnight = new Date("2026-12-31T16:59:59Z"); // 23:59:59 +07
  const atMidnight = new Date("2026-12-31T17:00:00Z"); // 00:00:00 +07
  assert.equal(localDate(beforeMidnight), "2026-12-31");
  assert.equal(localDate(atMidnight), "2027-01-01");
  assert.equal(seriesHorizon(localDate(beforeMidnight)), "2027-03-25");
  assert.equal(seriesHorizon(localDate(atMidnight)), "2027-03-26");
});

test("collapseSeriesTasks keeps ordinary, done, overdue, unscheduled, and only next open session", () => {
  const today = "2026-12-26";
  const rows = [
    { id: "ordinary", seriesId: null, seriesDate: null, plannedDate: "2027-01-10", dueDate: null, startTime: null, completedAt: null },
    { id: "done-past", seriesId: "s1", seriesDate: "2026-12-15", plannedDate: "2026-12-15", dueDate: null, startTime: "19:30", completedAt: new Date() },
    { id: "overdue-1", seriesId: "s1", seriesDate: "2026-12-22", plannedDate: "2026-12-22", dueDate: null, startTime: "19:30", completedAt: null },
    // Moved later session (seriesDate 2027-01-05 moved earlier to 2026-12-27) wins as next open.
    { id: "future-1", seriesId: "s1", seriesDate: "2026-12-29", plannedDate: "2026-12-29", dueDate: null, startTime: "19:30", completedAt: null },
    { id: "moved-early", seriesId: "s1", seriesDate: "2027-01-05", plannedDate: "2026-12-27", dueDate: null, startTime: "19:30", completedAt: null },
    { id: "future-2", seriesId: "s1", seriesDate: "2027-01-12", plannedDate: "2027-01-12", dueDate: null, startTime: "19:30", completedAt: null },
    { id: "inbox-moved", seriesId: "s1", seriesDate: "2027-01-19", plannedDate: null, dueDate: null, startTime: null, completedAt: null },
    { id: "s2-today", seriesId: "s2", seriesDate: "2026-12-26", plannedDate: "2026-12-26", dueDate: null, startTime: "09:00", completedAt: null },
    { id: "s2-next", seriesId: "s2", seriesDate: "2027-01-02", plannedDate: "2027-01-02", dueDate: null, startTime: "09:00", completedAt: null },
  ];
  assert.deepEqual(
    collapseSeriesTasks(rows, today).map((row) => row.id),
    ["ordinary", "done-past", "overdue-1", "moved-early", "inbox-moved", "s2-today"],
  );
});

test("countsInProjectProgress counts non-series always and series sessions up to today only", () => {
  const today = "2026-12-26";
  assert.equal(countsInProjectProgress({ seriesId: null, plannedDate: "2027-01-10", seriesDate: null }, today), true);
  assert.equal(countsInProjectProgress({ seriesId: "s1", plannedDate: "2026-12-25", seriesDate: "2026-12-25" }, today), true);
  assert.equal(countsInProjectProgress({ seriesId: "s1", plannedDate: "2026-12-26", seriesDate: "2026-12-26" }, today), true);
  assert.equal(countsInProjectProgress({ seriesId: "s1", plannedDate: "2026-12-27", seriesDate: "2026-12-27" }, today), false);
  // Session moved from future to today counts today.
  assert.equal(countsInProjectProgress({ seriesId: "s1", plannedDate: "2026-12-26", seriesDate: "2027-01-05" }, today), true);
  // Session moved from today to future does not count today.
  assert.equal(countsInProjectProgress({ seriesId: "s1", plannedDate: "2027-01-05", seriesDate: "2026-12-26" }, today), false);
});

test("changedTemplateFields detects all 11 template fields and ignores date normalization", () => {
  const base = {
    title: "English",
    notes: "Bring book",
    categoryId: "c1",
    projectId: "p1",
    stageId: "st1",
    startTime: "19:30:00",
    durationMinutes: 90,
    travelMinutes: 20,
    remindMinutes: 15,
    important: true,
    urgent: false,
  };
  assert.deepEqual(changedTemplateFields(base, { ...base, startTime: "19:30" }), []);
  assert.deepEqual(
    changedTemplateFields(base, {
      title: "Math",
      notes: "Online",
      categoryId: "c2",
      projectId: "p2",
      stageId: "st2",
      startTime: "20:00",
      durationMinutes: 60,
      travelMinutes: 0,
      remindMinutes: null,
      important: null,
      urgent: true,
    }),
    [
      "title",
      "notes",
      "categoryId",
      "projectId",
      "stageId",
      "startTime",
      "durationMinutes",
      "travelMinutes",
      "remindMinutes",
      "important",
      "urgent",
    ],
  );
});
