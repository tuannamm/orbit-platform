import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateNeighbors, estimateText, parseEstimateHours } from "./estimate-input.ts";

test("typed hours accept decimal separators and exact quarter-hour bounds", () => {
  for (const [text, expected] of [["1.5", 90], ["1,5", 90], [",5", 30], [".5", 30], ["1,50", 90], ["0.25", 15], ["12", 720], [" 2 ", 120]] as const) assert.equal(parseEstimateHours(text), expected);
  for (const text of ["0,3", "13", "", "text", "0", "-1", "1e0", "Infinity", "0.25000001", "0.25000000000000001", "1,2.5"]) assert.equal(parseEstimateHours(text), null, text);
  for (let minutes = 15; minutes <= 720; minutes += 15) assert.equal(parseEstimateHours(String(minutes / 60)), minutes);
});

test("invalid values name nearest valid hours without rounding silently", () => {
  assert.deepEqual(estimateNeighbors("0,3"), [0.25, 0.5]);
  assert.deepEqual(estimateNeighbors("13"), [12]);
  assert.deepEqual(estimateNeighbors(""), [0.25, 0.5]);
  assert.deepEqual(estimateNeighbors("text"), [0.25, 0.5]);
  assert.deepEqual(estimateNeighbors("-1"), [0.25]);
  assert.equal(estimateText("90", "vi"), "1,5");
  assert.equal(estimateText("hours:0,3", "vi"), "0,3");
  assert.equal(estimateText("720", "en"), "12");
});
