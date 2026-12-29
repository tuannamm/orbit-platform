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
