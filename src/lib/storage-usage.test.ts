import assert from "node:assert/strict";
import { test } from "node:test";
import { storageUsage, storageWarning, type OwnedFile } from "./storage-usage.ts";

test("bucket usage includes unassigned bytes but only ranks the account's files", () => {
  const objects = Array.from({ length: 12 }, (_, i) => ({ key: String(i), size: i + 1 }));
  const owned = new Map<string, OwnedFile>(objects.slice(0, 11).map(({ key }) => [key, { app: "Notes", id: key, name: key }]));
  const usage = storageUsage(objects, owned);
  assert.equal(usage.total, 78);
  assert.equal(usage.other, 12);
  assert.equal(usage.apps.Notes, 66);
  assert.deepEqual(usage.largest.map(f => f.size), [11,10,9,8,7,6,5,4,3,2,1]);
  assert.throws(() => storageUsage([{ key: "missing" }], owned));
});

test("storage warnings include the exact thresholds", () => {
  assert.deepEqual([79, 80, 94, 95, 101].map(n => storageWarning(n, 100)), [null, "warning", "warning", "critical", "critical"]);
});
