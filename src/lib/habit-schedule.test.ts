import assert from "node:assert/strict";
import test from "node:test";
import { canLogHabit, habitTotal, isHabitDue, isYesNoHabit, reviewRange, trackerRange, yesNoStatus } from "./habit-schedule.ts";

test("day review includes both days and their totals across a Monday month boundary", () => {
  assert.deepEqual(reviewRange("2024-01-01", "2024-01-01"), { from: "2023-12-01", to: "2024-01-31" });
  assert.equal(reviewRange("2024-09-02", "2024-09-02").from, "2024-08-01");
  assert.equal(reviewRange("2023-12-31", "2024-01-01").to, "2024-01-01");
  assert.deepEqual(reviewRange("2023-11-01", "2024-01-01"), trackerRange("2023-11-01"));
});

test("only today and yesterday accept logs across a Monday and year boundary", () => {
  const today = "2024-01-01";
  assert.equal(canLogHabit("2023-12-30", today), false);
  assert.equal(canLogHabit("2023-12-31", today), true);
  assert.equal(canLogHabit(today, today), true);
  assert.equal(canLogHabit("2024-01-02", today), false);
});

test("yes/no distinguishes missing, skipped and confirmed days for both directions", () => {
  for (const direction of ["build", "limit"] as const) {
    assert.equal(yesNoStatus(direction, 0, false), "missing");
    assert.equal(yesNoStatus(direction, 0, true), "skipped");
    assert.equal(yesNoStatus(direction, 0, false, true), direction === "limit" ? "met" : "missed");
    assert.equal(yesNoStatus(direction, 1, false), direction === "build" ? "met" : "missed");
  }
});

test("yes/no distinguishes a daily limit from a repeatable zero target", () => {
  const goal = { binaryLimit: false, measure: "check", direction: "build", period: "day", target: "1.000" } as const;
  assert(isYesNoHabit(goal));
  const limit = { ...goal, direction: "limit", target: "0.000" } as const;
  assert(!isYesNoHabit(limit));
  assert(isYesNoHabit({ ...limit, binaryLimit: true }));
  assert(!isYesNoHabit({ ...goal, direction: "limit" }));
  assert(!isYesNoHabit({ ...goal, period: "week" }));
  assert(!isYesNoHabit({ ...goal, target: "2" }));
  assert(!isYesNoHabit({ ...goal, measure: "quantity" }));
});

test("habit schedules respect start dates, Sundays and month boundaries", () => {
  const habit = { startDate: "2026-12-27", days: [7, 1], intervalDays: 3 };
  assert(!isHabitDue({ ...habit, frequency: "daily" }, "2026-12-26"));
  assert(isHabitDue({ ...habit, frequency: "weekdays" }, "2026-12-27"));
  assert(!isHabitDue({ ...habit, frequency: "weekdays" }, "2026-12-29"));
  assert(isHabitDue({ ...habit, frequency: "monthdays" }, "2027-01-01"));
  assert(isHabitDue({ ...habit, frequency: "interval" }, "2027-01-02"));
  assert(!isHabitDue({ ...habit, frequency: "interval" }, "2027-01-01"));
});

test("tracker loads both months across New Year and includes leap day", () => {
  assert.deepEqual(trackerRange("2027-01-03"), { from: "2026-12-01", to: "2027-01-31" });
  assert.deepEqual(trackerRange("2024-02-18"), { from: "2024-02-01", to: "2024-02-29" });
});

test("totals respect Monday, month boundaries, skips and decimal steps", () => {
  const entries = ["2026-12-27", "2026-12-28", "2027-01-01", "2027-01-01", "2027-01-03", "2027-01-04"]
    .map((date, i) => ({ date, amount: ["20", "1", "0.1", "0.2", "0", "3"][i] }));
  assert.equal(habitTotal("day", "2027-01-01", entries), 0.3);
  assert.equal(habitTotal("week", "2027-01-01", entries), 1.3);
  assert.equal(habitTotal("month", "2027-01-01", entries), 3.3);
});
