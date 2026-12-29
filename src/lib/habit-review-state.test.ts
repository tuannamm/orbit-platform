import assert from "node:assert/strict";
import test from "node:test";
import { historyRows } from "./habit-review-state.ts";

test("habit history keeps confirmed zeros separate from skipped days and other habits", () => {
  const now = new Date();
  const skip = { date: "2026-12-29", amount: "0.000", id: "skip", recordedAt: now, note: null };
  const reviews = [
    { date: "2026-12-28", zeroIds: ["a"], closedAt: now },
    { date: "2026-12-27", zeroIds: ["b"], closedAt: now },
  ];
  assert.deepEqual(historyRows([skip], reviews, "a").map(row => [row.date, row.amount]), [
    ["2026-12-28", null], ["2026-12-29", "0.000"],
  ]);
});
