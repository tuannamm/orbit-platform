import assert from "node:assert/strict";
import { test } from "node:test";
import { en } from "./en.ts";
import { vi } from "./vi.ts";
import { isLocale, resolveLocale } from "./locale.ts";
import { messagesFor } from "./messages.ts";
import { errorMessage, isErrorKey } from "./errors.ts";
import { calendarHeading, formatScheduledDuration, formatDateCompact, formatHours, formatCompactDate, formatCountdown, formatDayMonth, formatDuration, formatFullDateAria, formatShortTaskDate, formatTime, vietnamDate } from "./format.ts";
import { ValidationError, parseDuration, parseRemind, parseTravel, runTaskAction } from "../tasks.ts";

test("clear-data confirmation distinguishes singular and plural counts", () => {
  assert.equal(en.clearData.counts(0, 0), "This will permanently delete 0 tasks and 0 appointments.");
  assert.equal(en.clearData.counts(1, 1), "This will permanently delete 1 task and 1 appointment.");
  assert.equal(en.clearData.counts(2, 3), "This will permanently delete 2 tasks and 3 appointments.");
  assert.ok(vi.clearData.counts(2, 3).includes("2"));
  assert.ok(vi.clearData.counts(2, 3).includes("3"));
});

function shape(value: object): unknown {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    typeof item === "object" && item !== null ? shape(item) : typeof item]));
}
test("dictionaries have identical keys, value kinds, function arities, and nonempty strings", () => {
  assert.deepEqual(shape(vi), shape(en));
  function check(a: object, b: object) {
    for (const [key, item] of Object.entries(a)) {
      const translated = (b as Record<string, unknown>)[key];
      if (typeof item === "function") assert.equal(item.length, (translated as (...args: unknown[]) => string).length, key);
      else if (typeof item === "string") { assert.ok(item.trim(), key); assert.ok((translated as string).trim(), key); }
      else if (item && typeof item === "object") check(item, translated as object);
    }
  }
  check(en, vi);
});
test("English plural forms cover zero, one, and many without changing Vietnamese", () => {
  assert.equal(en.common.tasks(0), "0 tasks");
  assert.equal(en.common.tasks(1), "1 task");
  assert.equal(en.common.tasks(2), "2 tasks");
  assert.equal(en.common.items(1), "1 item");
  assert.equal(en.common.overdue(1), "Overdue by 1 day");
  assert.equal(en.common.overdue(2), "Overdue by 2 days");
  assert.equal(en.common.daysScheduled(1), "1 day has scheduled time in the next 7 days.");
  assert.equal(vi.common.tasks(1), "1 việc");
  assert.equal(vi.common.tasks(2), "2 việc");
});
test("account locale overrides cookie; unsupported and missing locales fall back", () => {
  assert.equal(resolveLocale("vi", "en"), "vi");
  assert.equal(resolveLocale("en", "vi"), "en");
  assert.equal(resolveLocale(undefined, "vi"), "vi");
  assert.equal(resolveLocale("fr", "invalid"), "en");
  assert.equal(resolveLocale(), "en");
  for (const value of [null, undefined, {}, "EN", "vi-VN", "en<script>"]) assert.equal(isLocale(value), false);
  assert.equal(messagesFor("en"), en);
  assert.equal(messagesFor("vi"), vi);
});
test("dates use Vietnam time, 24-hour clocks, and year-aware English and Vietnamese labels", () => {
  assert.equal(vietnamDate(new Date("2026-12-31T17:00:00Z")), "2027-01-01");
  for (const locale of ["en", "vi"] as const) {
    assert.equal(formatTime(new Date("2026-12-31T17:00:00Z"), locale), "00:00");
    assert.equal(formatTime("23:05:00", locale), "23:05");
  }
  assert.equal(formatCompactDate("2026-12-25", "en", "2026-12-31"), "Fri, 25 Dec");
  assert.equal(formatCompactDate("2026-12-25", "vi", "2026-12-31"), "T6, 25/12");
  assert.equal(formatCompactDate("2027-01-01", "en", "2026-12-31"), "Fri, 1 Jan 2027");
  assert.equal(formatCompactDate("2027-01-01", "vi", "2026-12-31"), "T6, 01/01/2027");
  assert.equal(formatDayMonth("2026-12-25", "en"), "25 December");
  assert.equal(formatShortTaskDate("2025-12-31", "2026-01-01", "en"), "31 December 2025");
  assert.equal(formatCompactDate("2026-02-30", "en"), "Not selected");
  assert.equal(formatCompactDate(null, "vi"), vi.dates.notSelected);
  assert.match(formatFullDateAria("2026-12-25", "2026-12-25", 1, false, "en"), /today, 1 scheduled item$/);
});
test("calendar headings retain both years across New Year and share month names within a month", () => {
  assert.equal(calendarHeading("2026-12-28", "2027-01-03", "2026-12-25", "week", "en"), "28 December, 2026 – 3 January, 2027");
  assert.equal(calendarHeading("2025-12-29", "2026-01-04", "2026-12-25", "week", "en"), "29 December, 2025 – 4 January, 2026");
  assert.equal(calendarHeading("2026-12-21", "2026-12-27", "2026-12-25", "week", "en"), "21 – 27 December");
  assert.equal(calendarHeading("2026-12-21", "2026-12-27", "2026-12-25", "month", "en", true), "Dec");
  assert.equal(calendarHeading("2026-09-01", "2026-09-30", "2026-12-25", "month", "en", true), "Sept");
  assert.equal(calendarHeading("2026-12-21", "2026-12-27", "2026-12-25", "month", "vi"), "Tháng 12");
  assert.equal(calendarHeading("2026-12-26", "2026-12-28", "2026-12-25", "week", "vi", true), "26–28/12");
  assert.equal(calendarHeading("2026-12-30", "2027-01-01", "2026-12-25", "week", "vi", true), "30/12/2026–1/1, 2027");
});

test("calendar selected day headings format today, weekday, and other years", async () => {
  const { formatCalendarDayHeading } = await import("./format.ts");
  assert.equal(formatCalendarDayHeading("2026-12-26", "2026-12-26", "en"), "Today, 26 December");
  assert.equal(formatCalendarDayHeading("2026-12-27", "2026-12-26", "en"), "Sunday, 27 December");
  assert.equal(formatCalendarDayHeading("2027-01-01", "2026-12-26", "en"), "Friday, 1 January 2027");
  assert.equal(formatCalendarDayHeading("2026-12-26", "2026-12-26", "vi"), "Hôm nay, 26/12");
  assert.equal(formatCalendarDayHeading("2026-12-27", "2026-12-26", "vi"), "Chủ Nhật, 27/12");
  assert.equal(formatCalendarDayHeading("2027-01-01", "2026-12-26", "vi"), "Thứ Sáu, 01/01/2027");
});
test("durations and countdowns use complete localized messages", () => {
  assert.equal(formatDuration(90, "en"), "1 h 30 min");
  assert.equal(formatDuration(90, "vi"), "1 giờ 30 phút");
  assert.equal(formatDuration(0, "en"), "0 min");
  assert.equal(formatCountdown("2026-12-25T00:00:00Z", Date.parse("2026-12-25T00:00:00Z"), "leave", "en"), "Time to leave");
  assert.equal(formatCountdown("bad", 0, "start", "vi"), "");
});
test("validation actions return typed nonpersonal error keys and optional numeric parameters", async () => {
  const result = await runTaskAction({ parse: () => { throw new ValidationError("titleLength", { max: 500 }); }, getUser: async () => null, mutate: async () => true, fallbackError: "save" });
  assert.deepEqual(result, { ok: false, code: "invalid", error: "titleLength", params: { max: 500 } });
  assert.ok(isErrorKey("titleLength"));
  assert.equal(isErrorKey("private task title"), false);
  assert.equal(errorMessage(en, "titleRequired"), "Task title cannot be empty.");
  for (const [parse, key] of [[parseDuration, "durationRange"], [parseTravel, "travelRange"], [parseRemind, "remindRange"]] as const) {
    assert.throws(() => parse("99999"), (error: unknown) => error instanceof ValidationError && error.key === key);
  }
});


test("decimal hour formatter covers short, compact, long, and odd-minute totals in both languages", () => {
  const cases: Array<[number, string, string, string, string, string, string]> = [
    [0, "0 h", "0h", "0 hours", "0 giờ", "0h", "0 giờ"],
    [15, "0.25 h", "0.25h", "0.25 hours", "0,25 giờ", "0,25h", "0,25 giờ"],
    [25, "0.42 h", "0.42h", "0.42 hours", "0,42 giờ", "0,42h", "0,42 giờ"],
    [30, "0.5 h", "0.5h", "0.5 hours", "0,5 giờ", "0,5h", "0,5 giờ"],
    [45, "0.75 h", "0.75h", "0.75 hours", "0,75 giờ", "0,75h", "0,75 giờ"],
    [60, "1 h", "1h", "1 hour", "1 giờ", "1h", "1 giờ"],
    [70, "1.17 h", "1.17h", "1.17 hours", "1,17 giờ", "1,17h", "1,17 giờ"],
    [90, "1.5 h", "1.5h", "1.5 hours", "1,5 giờ", "1,5h", "1,5 giờ"],
    [600, "10 h", "10h", "10 hours", "10 giờ", "10h", "10 giờ"],
    [720, "12 h", "12h", "12 hours", "12 giờ", "12h", "12 giờ"],
  ];
  for (const [minutes, enShort, enCompact, enLong, viShort, viCompact, viLong] of cases) {
    assert.equal(formatHours(minutes, "en"), enShort);
    assert.equal(formatHours(minutes, "en", "compact"), enCompact);
    assert.equal(formatHours(minutes, "en", "long"), enLong);
    assert.equal(formatHours(minutes, "vi"), viShort);
    assert.equal(formatHours(minutes, "vi", "compact"), viCompact);
    assert.equal(formatHours(minutes, "vi", "long"), viLong);
  }
  assert.equal(formatDateCompact("2026-12-25", "2026-12-31", "en"), "25 Dec");
  assert.equal(formatDateCompact("2027-01-01", "2026-12-31", "en"), "1 Jan 2027");
  assert.equal(formatDateCompact("2026-12-25", "2026-12-31", "vi"), "25/12");
  assert.equal(formatDateCompact("2027-01-01", "2026-12-31", "vi"), "01/01/2027");
  assert.equal(formatDateCompact("2026-02-30", "2026-12-31", "en"), "");
  assert.equal(en.overviewView.doneToday(1), "1 task done");
  assert.equal(en.overviewView.doneToday(2), "2 tasks done");
  assert.equal(vi.overviewView.doneToday(2), "2 đã xong");
});

test("day headings preserve Vietnamese text and show other years in both languages", async () => {
  const { formatDayHeading } = await import("./format.ts");
  for (const [locale, sameYear, otherYear] of [
    ["en", "26 December", "1 January 2027"],
    ["vi", "26 tháng 12", "1 tháng 1, 2027"],
  ] as const) {
    assert.equal(formatDayHeading("2026-12-26", "2026-12-26", locale), sameYear);
    assert.equal(formatDayHeading("2027-01-01", "2026-12-26", locale), otherYear);
    assert.equal(formatDayHeading("2026-02-30", "2026-12-26", locale), "");
    assert.equal(formatDayHeading("invalid", "2026-12-26", locale), "");
  }
});

test("clock intervals use hours and minutes and scheduled totals use decimal only at quarter hours", () => {
  assert.equal(formatDuration(80, "vi"), "1 giờ 20 phút");
  assert.equal(formatDuration(340, "vi"), "5 giờ 40 phút");
  assert.equal(formatDuration(80, "en"), "1 h 20 min");
  assert.equal(formatScheduledDuration(630, "vi"), "10,5 giờ");
  assert.equal(formatScheduledDuration(80, "vi"), "1 giờ 20 phút");
  assert.equal(formatScheduledDuration(70, "en"), "1 h 10 min");
  assert.equal(formatScheduledDuration(0, "en"), "0 h");
});
