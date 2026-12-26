import assert from "node:assert/strict";
import { test } from "node:test";
import { uniqueOverlaps } from "./overlaps.ts";
import type { TimedItem } from "./schedule.ts";

test("overlap summaries deduplicate partners, retain the first timeline row, and sort by time", () => {
  const item = (id: string, partner: string, start: string) => ({ kind: "task", id, title: `Title ${id}`, overlaps: [{ kind: "task", id: partner, title: `Title ${partner}`, start, end: "12:00", minutes: 30 }] }) as TimedItem;
  const rows = uniqueOverlaps([item("a", "b", "11:00"), item("b", "a", "11:00"), item("c", "d", "09:00")]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.start), ["09:00", "11:00"]);
  assert.equal(rows[1].target, "task:a");
  assert.equal(rows[1].a, "Title a");
  assert.equal(rows[1].b, "Title b");
  assert.deepEqual(uniqueOverlaps([]), []);
});
