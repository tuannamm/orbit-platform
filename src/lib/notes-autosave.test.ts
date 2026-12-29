import assert from "node:assert/strict";
import { test } from "node:test";
import { drainNote } from "./notes-autosave.ts";
import type { Note } from "./notes-types.ts";

const note: Note = { id: "", body: "first", title: "", folderId: null, tagIds: [], updatedAt: "", revision: 0 };

test("autosave merges typing during insert and continues with the returned id and revision", async () => {
  const draft = { current: { ...note } };
  const writes: string[] = [];
  const error = await drainNote(draft, async change => {
    assert.equal(change.kind, "note");
    assert.equal(change.id, writes.length ? "saved" : undefined);
    assert.equal(change.revision, writes.length);
    writes.push(change.body);
    if (writes.length === 1) draft.current = { ...note, body: "second" };
    return { id: "saved", data: { notes: [{ ...note, id: "saved", revision: writes.length }], folders: [], tags: [] } };
  }, () => {});
  assert.equal(error, null);
  assert.deepEqual(writes, ["first", "second"]);
  assert.equal(draft.current, null);
});

test("autosave keeps the latest draft when a write fails", async () => {
  const draft = { current: note };
  const error = await drainNote(draft, async () => {
    draft.current = { ...note, body: "updated" };
    return { error: "conflict" };
  }, () => assert.fail());
  assert.equal(error, "conflict");
  assert.equal(draft.current.body, "updated");
});

test("autosave converts editor attribute maps for Server Actions", async () => {
  const attrs = Object.assign(Object.create(null), { level: 2 });
  const draft = { current: { ...note, document: { type: "heading", attrs } } };
  await drainNote(draft, async change => {
    assert.equal(change.kind, "note");
    assert.deepEqual(change.document?.attrs, { level: 2 });
    return { error: "failed" };
  }, () => assert.fail());
});
