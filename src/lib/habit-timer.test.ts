import assert from "node:assert/strict";
import test from "node:test";
import { elapsedMs } from "./habit-timer.ts";

test("timers resume after a pause, ignore backwards clock changes and cap countdowns", () => {
  const clock = { started: 4000, elapsed: 2000, limit: null };
  assert.equal(elapsedMs(clock, 7000), 5000);
  assert.equal(elapsedMs({ ...clock, started: null }, 7000), 2000);
  assert.equal(elapsedMs(clock, 3000), 2000);
  assert.equal(elapsedMs({ ...clock, limit: 4000 }, 9000), 4000);
});
