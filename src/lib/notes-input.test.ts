import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNotesChange } from "./notes-input.ts";

const id = crypto.randomUUID();
const note = { kind: "note", revision: 0, title: "", body: "  code\n", folderId: null, tagIds: [id] };

test("notes preserve code indentation and accept only editable fields", () => {
  assert.deepEqual(parseNotesChange({ ...note, userId: "other", deletedAt: true }), { ...note, id: undefined });
  assert.deepEqual(parseNotesChange({ kind: "folder", name: "  Work ", parentId: id }),
    { kind: "folder", name: "Work", parentId: id, id: undefined });
});

test("notes reject malformed actions, empty input and invalid revisions or links", () => {
  for (const value of [null, {}, { kind: "deleteTag" }, { kind: "deleteNote", id }, { ...note, id },
    { ...note, tagIds: [id, id] }, { ...note, folderId: "bad" }, { ...note, body: "  " },
    { ...note, body: "a".repeat(100001) }, { kind: "tag", name: "\0" }, { kind: "folder", name: " " }]) {
    assert.equal(parseNotesChange(value), null);
  }
});

test("rich notes validate structure and links before storage", () => {
  const content = (href: string) => ({ type: "doc", content: [{ type: "paragraph", content: [
    { type: "text", text: "docs", marks: [{ type: "link", attrs: { href } }] },
  ] }] });
  assert(parseNotesChange({ ...note, document: content("https://example.com") }));
  for (const document of [content("javascript:alert(1)"), { type: "text", text: "unwrapped" },
    { type: "doc", content: [{ type: "script" }] }]) {
    assert.equal(parseNotesChange({ ...note, document }), null);
  }
  assert.deepEqual(parseNotesChange({ kind: "clearSamples" }), { kind: "clearSamples" });
});
