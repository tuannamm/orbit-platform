import assert from "node:assert/strict";
import test from "node:test";
import { habitInsights } from "./habit-insights.ts";

const h = { id: "a", startDate: "2026-12-24", frequency: "daily", intervalDays: 1, days: [],
  direction: "build", period: "day", target: "1" } as const;
const habit = { ...h, days: [] as number[] };
const entry = (date: string, amount = "1") => ({ date, amount });
const review = (date: string, zeroIds: string[] = []) => ({ date, zeroIds, habitIds: ["a"] });

test("skips are neutral and past missing days break streaks without adding invented results", () => {
  const stats = habitInsights(habit, "2026-12-30", [
    entry("2026-12-24"), entry("2026-12-25","0"), entry("2026-12-26"), entry("2026-12-28"), entry("2026-12-29","0"),
  ], []);
  assert.deepEqual([stats.met, stats.missed, stats.current, stats.best], [3, 0, 1, 2]);
  assert.equal(stats.days.at(-2)?.skip, true);
});

test("limits distinguish no data, open days, explicit zero, over limit and skip", () => {
  const stats = habitInsights({ ...habit, direction: "limit", target: "0" }, "2026-12-28",
    [entry("2026-12-25","0"),entry("2026-12-26")], [review("2026-12-25"),review("2026-12-27",["a"])]);
  assert.deepEqual([stats.met, stats.missed, stats.current], [1, 1, 1]);
  assert.equal(stats.days.at(-2)?.skip, false);
  assert.equal(stats.days.at(-1)?.amount, null);
  assert.equal(habitInsights({ ...habit, direction: "limit" }, "2026-12-24", [entry("2026-12-24")], []).met, 0);
});

test("weekly targets count once across years and ongoing months do not fail early", () => {
  const logs = [entry("2026-12-28","0.1"),entry("2027-01-02","0.2")];
  const stats = habitInsights({ ...habit, period: "week", target: "0.3" }, "2027-01-05", logs, []);
  assert.deepEqual([stats.met, stats.missed, stats.current], [1, 0, 1]);
  const month = habitInsights({ ...habit, period: "month" }, "2027-01-05", logs, []);
  assert.deepEqual([month.met, month.missed], [0, 1]);
});

test("previous targets apply before their replacement date", () => {
  const stats = habitInsights(habit, "2026-12-25", [entry("2026-12-24"),entry("2026-12-25")], [],
    [{ ...habit, until: "2026-12-25", target: "2" }]);
  assert.deepEqual([stats.met, stats.missed], [1, 1]);
});

test("a daily limit streak counts confirmed days, ignores skips and resets on use", () => {
  const limit = { ...habit, direction: "limit", target: "0" } as const;
  const closed = [review("2026-12-24", ["a"]), review("2026-12-26", ["a"])];
  const logs = [entry("2026-12-25", "0")];
  const stats = habitInsights(limit, "2026-12-27", logs, closed);
  assert.equal(stats.current, 2);
  assert.deepEqual(stats.days.slice(-4).map(day => day.result), ["met", "skipped", "met", "missing"]);
  assert.equal(habitInsights(limit, "2026-12-27", [...logs, entry("2026-12-27")], closed).current, 0);
  assert.equal(habitInsights(limit, "2026-12-28", logs, closed).current, 0);
});
