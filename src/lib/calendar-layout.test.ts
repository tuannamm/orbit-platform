import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutCalendarItems } from "./calendar-layout.ts";

const item = (id: string, date: string, startTime: string, durationMinutes: number, leaveTime: string | null = null, leavesPreviousDay = false) => ({ id, date, startTime, durationMinutes, leaveTime, leavesPreviousDay });

test("overlapping busy intervals use separate lanes; touching intervals do not", () => {
  const result = layoutCalendarItems([item("a", "2026-12-25", "09:00", 60), item("b", "2026-12-25", "09:30", 60), item("c", "2026-12-25", "10:30", 30)], "2026-12-25");
  assert.deepEqual(result.map(({ lane, lanes }) => [lane, lanes]), [[0, 2], [1, 2], [0, 1]]);
});

test("splits travel and duration across midnight without losing either", () => {
  const items = [item("a", "2026-12-25", "00:15", 60, "23:45", true), item("b", "2026-12-25", "23:30", 90)];
  assert.deepEqual(layoutCalendarItems(items, "2026-12-24").map(({ start, end, travelEnd }) => [start, end, travelEnd]), [[1425, 1440, 1440]]);
  assert.deepEqual(layoutCalendarItems(items, "2026-12-26").map(({ start, end, travelEnd }) => [start, end, travelEnd]), [[0, 60, 0]]);
});

test("ignores untimed items and clips to the requested date", () => {
  assert.deepEqual(layoutCalendarItems([{ ...item("a", "2026-12-25", "09:00", 30), startTime: null }], "2026-12-25"), []);
  assert.deepEqual(layoutCalendarItems([item("a", "2026-12-25", "09:00", 30)], "2026-12-26"), []);
});

test("calendar headings omit the current year and collapse shared month names", async () => {
  const { calendarHeading } = await import("./calendar-layout.ts");
  assert.equal(calendarHeading("2026-12-25", "2026-12-27", "2026-12-25", "month"), "Tháng 12");
  assert.equal(calendarHeading("2026-12-25", "2026-12-27", "2026-12-25", "week"), "25 – 27 tháng 12");
  assert.equal(calendarHeading("2026-12-30", "2027-01-01", "2026-12-25", "week"), "30 tháng 12 – 1 tháng 1, 2027");
  assert.equal(calendarHeading("2027-02-01", "2027-02-07", "2026-12-25", "week"), "1 – 7 tháng 2, 2027");
  assert.equal(calendarHeading("2025-12-29", "2026-01-04", "2026-12-25", "week"), "29 tháng 12, 2025 – 4 tháng 1");
  assert.equal(calendarHeading("2025-12-25", "2025-12-27", "2026-12-25", "month"), "Tháng 12, 2025");
});

test("short appointments keep their exact start after a separate travel lead-in", () => {
  const result = layoutCalendarItems([item("a", "2026-12-25", "17:00", 15, "16:30"), item("b", "2026-12-25", "18:00", 30)], "2026-12-25");
  assert.deepEqual(result.map(({ start, end, travelEnd }) => [start, end, travelEnd]), [[990, 1035, 1020], [1080, 1110, 1080]]);
});
