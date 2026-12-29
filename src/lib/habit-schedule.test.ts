import assert from "node:assert/strict";
import test from "node:test";
import { isHabitDue } from "./habit-schedule.ts";

test("habit schedules respect start dates, Sundays and month boundaries", () => {
  const habit = { startDate: "2026-12-27", days: [7, 1], intervalDays: 3 };
  assert(!isHabitDue({ ...habit, frequency: "daily" }, "2026-12-26"));
  assert(isHabitDue({ ...habit, frequency: "weekdays" }, "2026-12-27"));
  assert(!isHabitDue({ ...habit, frequency: "weekdays" }, "2026-12-29"));
  assert(isHabitDue({ ...habit, frequency: "monthdays" }, "2027-01-01"));
  assert(isHabitDue({ ...habit, frequency: "interval" }, "2027-01-02"));
  assert(!isHabitDue({ ...habit, frequency: "interval" }, "2027-01-01"));
});
