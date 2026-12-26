import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHECKLIST_LIMIT,
  CHECKLIST_TEXT_MAX,
  checklistProgress,
  checklistStructureKey,
  mergeChecklistTemplate,
  normalizeTemplateChecklist,
  parseChecklistDirection,
  parseChecklistId,
  parseChecklistText,
  reorderChecklistItem,
  splitChecklistLines,
} from "./checklist.ts";
import { prepareChecklistSubmission } from "./checklist-draft.ts";
import { ValidationError } from "./tasks.ts";

test("parseChecklistId normalizes valid UUIDs and rejects invalid values", () => {
  const id = "550E8400-E29B-41D4-A716-446655440000";
  assert.equal(parseChecklistId(id), id.toLowerCase());
  for (const bad of ["", "not-a-uuid", null, 123, {}]) {
    assert.throws(() => parseChecklistId(bad), (error: unknown) => error instanceof ValidationError && error.key === "dataInvalid");
  }
});

test("parseChecklistText trims, normalizes, and enforces 1..200 code points", () => {
  assert.equal(parseChecklistText("  Mua sữa  "), "Mua sữa");
  const nfd = "e\u0301";
  assert.equal(parseChecklistText(nfd), "é");
  assert.equal(parseChecklistText("a".repeat(CHECKLIST_TEXT_MAX)).length, CHECKLIST_TEXT_MAX);
  const emojis = "😀".repeat(CHECKLIST_TEXT_MAX);
  assert.equal([...parseChecklistText(emojis)].length, CHECKLIST_TEXT_MAX);

  for (const bad of ["", "   ", "a".repeat(CHECKLIST_TEXT_MAX + 1), "😀".repeat(CHECKLIST_TEXT_MAX + 1), "a\0b", null]) {
    assert.throws(() => parseChecklistText(bad), (error: unknown) => error instanceof ValidationError && error.key === "checklistTextLength");
  }
});

test("splitChecklistLines handles CRLF, LF, blank lines, and trimming", () => {
  assert.deepEqual(splitChecklistLines("  One \r\n\r\n Two\n   \nThree  "), ["One", "Two", "Three"]);
  assert.deepEqual(splitChecklistLines("  \n\r\n  "), []);
});

test("parseChecklistDirection accepts up/down only", () => {
  assert.equal(parseChecklistDirection("up"), "up");
  assert.equal(parseChecklistDirection("down"), "down");
  assert.throws(() => parseChecklistDirection("left"), (error: unknown) => error instanceof ValidationError && error.key === "directionInvalid");
});

test("checklistProgress, template normalization, structure key, and merge", () => {
  const a = { id: "550e8400-e29b-41d4-a716-446655440001", text: "One", done: true };
  const b = { id: "550e8400-e29b-41d4-a716-446655440002", text: "Two", done: false };
  const c = { id: "550e8400-e29b-41d4-a716-446655440003", text: "Three", done: true };

  assert.deepEqual(checklistProgress([]), { done: 0, total: 0 });
  assert.deepEqual(checklistProgress([a, b, c]), { done: 2, total: 3 });

  const template = normalizeTemplateChecklist([a, b]);
  assert.deepEqual(template, [
    { id: a.id, text: "One", done: false },
    { id: b.id, text: "Two", done: false },
  ]);

  assert.equal(checklistStructureKey([a, b]), checklistStructureKey(template));
  assert.notEqual(checklistStructureKey([a, b]), checklistStructureKey([b, a]));
  assert.notEqual(checklistStructureKey([a, b]), checklistStructureKey([{ ...a, text: "One edited" }, b]));

  const merged = mergeChecklistTemplate([
    { id: a.id, text: "One renamed", done: false },
    { id: c.id, text: "Three new", done: false },
  ], [a, b]);
  assert.deepEqual(merged, [
    { id: a.id, text: "One renamed", done: true },
    { id: c.id, text: "Three new", done: false },
  ]);
  assert.equal(CHECKLIST_LIMIT, 50);
});

test("prepareChecklistSubmission handles duplicate lines, existing text, retries, and edits", () => {
  let seq = 0;
  const nextId = () => `550e8400-e29b-41d4-a716-${String(++seq).padStart(12, "0")}`;

  // Two equal pasted lines get distinct IDs.
  const two = prepareChecklistSubmission(new Map(), ["Check room", "Check room"], nextId);
  assert.equal(two.payload.length, 2);
  assert.notEqual(two.payload[0].id, two.payload[1].id);
  assert.deepEqual(two.payload.map((entry) => entry.text), ["Check room", "Check room"]);

  // Three equal pasted lines get three distinct IDs.
  const three = prepareChecklistSubmission(new Map(), ["Repeat", "Repeat", "Repeat"], nextId);
  assert.equal(new Set(three.payload.map((entry) => entry.id)).size, 3);

  // Submitting text equal to an existing item after a cleared map creates a fresh ID.
  const existingLike = prepareChecklistSubmission(new Map(), ["Check room"], nextId);
  assert.notEqual(existingLike.payload[0].id, two.payload[0].id);
  assert.notEqual(existingLike.payload[0].id, two.payload[1].id);

  // Retrying unchanged failed input reuses exact IDs by position and text.
  const retry = prepareChecklistSubmission(two.nextPending, ["Check room", "Check room"], nextId);
  assert.deepEqual(retry.payload, two.payload);

  // Changing one line after a failure gets a new ID for that line while preserving unchanged positions and dropping stale keys.
  const changed = prepareChecklistSubmission(three.nextPending, ["Repeat", "Edited", "Repeat"], nextId);
  assert.equal(changed.payload[0].id, three.payload[0].id);
  assert.notEqual(changed.payload[1].id, three.payload[1].id);
  assert.equal(changed.payload[2].id, three.payload[2].id);
  assert.equal(changed.nextPending.size, 3);
});

test("reorderChecklistItem is idempotent and handles stale neighbours safely", () => {
  const a = { id: "550e8400-e29b-41d4-a716-446655440001", text: "A", done: false };
  const b = { id: "550e8400-e29b-41d4-a716-446655440002", text: "B", done: false };
  const c = { id: "550e8400-e29b-41d4-a716-446655440003", text: "C", done: false };
  const x = { id: "550e8400-e29b-41d4-a716-446655440004", text: "X", done: false };

  const up = reorderChecklistItem([a, b, c], c.id, "up", b.id);
  assert.deepEqual(up?.map((i) => i.id), [a.id, c.id, b.id]);
  assert.equal(reorderChecklistItem(up!, c.id, "up", b.id), null);

  const down = reorderChecklistItem([a, b, c], a.id, "down", b.id);
  assert.deepEqual(down?.map((i) => i.id), [b.id, a.id, c.id]);
  assert.equal(reorderChecklistItem(down!, a.id, "down", b.id), null);

  assert.equal(reorderChecklistItem([a, b, c], x.id, "up", b.id), null);
  assert.equal(reorderChecklistItem([a, b, c], c.id, "up", x.id), null);
  assert.equal(reorderChecklistItem([a, b, c], b.id, "up", b.id), null);

  // Another tab inserted X between B and C: moving C up past B places C directly before B.
  const shiftedUp = reorderChecklistItem([a, b, x, c], c.id, "up", b.id);
  assert.deepEqual(shiftedUp?.map((i) => i.id), [a.id, c.id, b.id, x.id]);
  assert.equal(reorderChecklistItem(shiftedUp!, c.id, "up", b.id), null);

  // Another tab inserted X between A and B: moving A down past B places A directly after B.
  const shiftedDown = reorderChecklistItem([a, x, b, c], a.id, "down", b.id);
  assert.deepEqual(shiftedDown?.map((i) => i.id), [x.id, b.id, a.id, c.id]);
  assert.equal(reorderChecklistItem(shiftedDown!, a.id, "down", b.id), null);

  // Distances greater than one: move last item to first, and first item to last.
  const d = { id: "550e8400-e29b-41d4-a716-446655440005", text: "D", done: false };
  const e = { id: "550e8400-e29b-41d4-a716-446655440006", text: "E", done: false };
  const farUp = reorderChecklistItem([a, b, c, d, e], e.id, "up", a.id);
  assert.deepEqual(farUp?.map((i) => i.id), [e.id, a.id, b.id, c.id, d.id]);
  assert.equal(reorderChecklistItem(farUp!, e.id, "up", a.id), null);

  const farDown = reorderChecklistItem([a, b, c, d, e], a.id, "down", e.id);
  assert.deepEqual(farDown?.map((i) => i.id), [b.id, c.id, d.id, e.id, a.id]);
  assert.equal(reorderChecklistItem(farDown!, a.id, "down", e.id), null);

  // Middle jump while another tab deleted an item in between.
  const midJumpAfterDelete = reorderChecklistItem([a, b, d, e], e.id, "up", b.id);
  assert.deepEqual(midJumpAfterDelete?.map((i) => i.id), [a.id, e.id, b.id, d.id]);
  assert.equal(reorderChecklistItem(midJumpAfterDelete!, e.id, "up", b.id), null);
});
