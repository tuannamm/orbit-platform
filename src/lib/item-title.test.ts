import assert from "node:assert/strict";
import { test } from "node:test";
import { isTitleDoubleTap } from "./item-title.ts";

test("title double taps accept fast touch timings, but reject slow taps and different locations", () => {
  const first = { at: 1000, x: 80, y: 100 };
  for (const interval of [80, 200, 290, 350]) assert(isTitleDoubleTap(first, { ...first, at: first.at + interval }));
  for (const interval of [0, 351, 700]) assert(!isTitleDoubleTap(first, { ...first, at: first.at + interval }));
  assert(!isTitleDoubleTap(null, first));
  assert(!isTitleDoubleTap(first, { at: 1200, x: 80, y: 150 }));
});
