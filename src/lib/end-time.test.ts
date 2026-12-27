import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEndTime } from "./end-time.ts";

test("a new end time changes the duration, or the start of a video or unscheduled task", () => {
  assert.deepEqual(applyEndTime("17:00", "16:15", 30, false), { minutes: 45, rounded: false });
  assert.deepEqual(applyEndTime("16:50", "16:15", 30, false), { minutes: 30, rounded: true });
  assert.deepEqual(applyEndTime("16:16", "16:15", 30, false), { minutes: 15, rounded: true });
  assert.deepEqual(applyEndTime("00:30", "23:30", 30, false), { minutes: 60, rounded: false });
  assert.deepEqual(applyEndTime("04:15", "16:15", 30, false), { minutes: 720, rounded: false });
  for (const end of ["16:15", "16:00", "04:16"]) assert.equal(applyEndTime(end, "16:15", 30, false), null);
  assert.deepEqual(applyEndTime("17:00", "16:15", 37, true), { startTime: "16:23" });
  assert.deepEqual(applyEndTime("00:10", "", 30, false), { startTime: "23:40" });
  assert.equal(applyEndTime("17:00", "", NaN, false), null);
});
