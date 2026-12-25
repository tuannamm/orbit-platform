import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewDay } from "./review.ts";

test("Vietnam review changes at 03:00 even across month, leap day and year boundaries", () => {
  for (const [previous, next] of [
    ["2026-12-31", "2027-01-01"],
    ["2028-02-29", "2028-03-01"],
    ["2026-04-30", "2026-05-01"],
  ]) {
    assert.equal(reviewDay(new Date(previous + "T19:59:59.999Z")), previous);
    assert.equal(reviewDay(new Date(previous + "T20:00:00Z")), next);
    assert.equal(reviewDay(new Date(previous + "T17:00:00Z")), previous);
  }
});
