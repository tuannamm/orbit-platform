import assert from "node:assert/strict";
import { test } from "node:test";
import { clearReviewDecisions, decidedStorageKey, readDecidedIds } from "./review-storage.ts";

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

test("clearing review decisions preserves other accounts and unrelated storage", () => {
  const original = globalThis.window;
  const removed: string[] = [];
  try {
    const sessionStorage = {
      "orbit:review:decided:one:2026-12-25": "[]",
      "orbit:review:decided:one:2026-12-26": "[]",
      "orbit:review:decided:two:2026-12-25": "[]",
      unrelated: "keep",
      removeItem: (key: string) => removed.push(key),
    };
    Object.defineProperty(globalThis, "window", { configurable: true, value: { sessionStorage } });
    clearReviewDecisions("one");
    assert.deepEqual(removed, ["orbit:review:decided:one:2026-12-25", "orbit:review:decided:one:2026-12-26"]);
    Object.defineProperty(globalThis, "window", { configurable: true, value: { get sessionStorage() { throw Error(); } } });
    assert.doesNotThrow(() => clearReviewDecisions("one"));
  } finally {
    if (original === undefined) Reflect.deleteProperty(globalThis, "window");
    else Object.defineProperty(globalThis, "window", { configurable: true, value: original });
  }
});
