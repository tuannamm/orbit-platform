import assert from "node:assert/strict";
import { test } from "node:test";
import { decidedStorageKey, readDecidedIds } from "./review-storage.ts";

test("review decisions are scoped by user and day and tolerate invalid storage", () => {
  assert.equal(decidedStorageKey("user", "2026-12-25"), "orbit:review:decided:user:2026-12-25");
  const original = globalThis.window;
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: { sessionStorage: { getItem: () => '["one",3,"two"]' } } });
    assert.deepEqual(readDecidedIds("key"), ["one", "two"]);
    Object.defineProperty(globalThis, "window", { configurable: true, value: { sessionStorage: { getItem: () => "{" } } });
    assert.deepEqual(readDecidedIds("key"), []);
  } finally {
    if (original === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: original });
  }
});
