import assert from "node:assert/strict";
import { test } from "node:test";
import { isTitleDoubleTap, isTitleTap } from "./item-title.ts";

test("title double taps accept fast touch timings, but reject slow taps and different locations", () => {
  const first = { at: 1000, x: 80, y: 100 };
  for (const interval of [60, 80, 200, 290, 350]) assert(isTitleDoubleTap(first, { ...first, at: first.at + interval }));
  for (const interval of [0, 351, 400, 700]) assert(!isTitleDoubleTap(first, { ...first, at: first.at + interval }));
  assert(!isTitleDoubleTap(null, first));
  assert(!isTitleDoubleTap(first, { at: 1200, x: 80, y: 150 }));
});

test("only short stationary pointer gestures count as name taps", () => {
  const start = { at: 100, x: 80, y: 100 };
  assert.ok(isTitleTap(start, { ...start, at: 160 }));
  assert.ok(isTitleTap(start, { ...start, at: 390 }));
  assert.ok(!isTitleTap(start, { ...start, at: 800 }));
  assert.ok(!isTitleTap(start, { ...start, at: 160, x: 120 }));
  assert.ok(!isTitleTap(null, start));
});
