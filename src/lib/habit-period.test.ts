import test from "node:test";
import assert from "node:assert/strict";
import { habitDays, periodRange, summarizePeriod } from "./habit-period.ts";

const h = { id: "a", period: "day", target: "1", direction: "limit", startDate: "2024-01-01",
  frequency: "daily", intervalDays: 1, pausedAt: null, archivedAt: null } as const;
const habit = { ...h, days: [] as number[] };
test("period boundaries cover leap years and Monday through Sunday across years", () => {
  assert.equal(periodRange("2024-02-02", "month").end, "2024-02-29");
  assert.deepEqual(periodRange("2027-01-03", "week"), { start: "2026-12-28", end: "2027-01-03", next: "2027-01-04" });
});
test("calendar distinguishes skipped, confirmed zero, missing and unreviewed limits", () => {
  const days = habitDays(habit, [{ date: "2026-12-28", amount: "0" }, { date: "2026-12-30", amount: "1" }],
    [{ date: "2026-12-29", zeroIds: ["a"], habitIds: ["a"] }], [], "2026-12-28", "2027-01-03", "2026-12-31");
  assert.deepEqual(days.map(d => d.status), ["skipped", "met", "logged", "missing"]);
  const summary = summarizePeriod(days, "week", "2026-12-31", "2026-12-31");
  assert.deepEqual([summary.logged, summary.skipped, summary.met, summary.missed], [2,1,1,0]);
});
test("weekly goals count once, pending until complete and never graded as monthly", () => {
  const days = habitDays({ ...habit, period: "week", direction: "build" },
    [{ date: "2026-12-30", amount: "0.8" }, { date: "2026-12-30", amount: "0.1" }], [], [], "2026-12-28", "2027-01-03", "2027-01-04");
  assert.equal(summarizePeriod(days,"week","2026-12-30","2026-12-31").status, null);
  assert.equal(summarizePeriod(days,"week","2026-12-30","2027-01-04").status, "missed");
  assert.equal(summarizePeriod(days,"month","2026-12-30","2027-01-04").status, null);
  assert.equal(summarizePeriod(days,"month","2026-12-30","2027-01-04").total, 0.9);
});
