import assert from "node:assert/strict";
import { after, test } from "node:test";
import { eq } from "drizzle-orm";
import { notes, user, noteFolders, noteTags, noteTagLinks } from "../db/schema.ts";
import type { NotesChange } from "./notes-types.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";

const isolated = await createIsolatedTestDatabase("notes");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
after(async () => {
  await db.$client.end();
  await isolated.drop();
});
const { readNotes, editNotes } = await import("./notes.ts");
await db.insert(user).values(["a", "b"].map(id => ({ id, name: id, email: id + "@example.test" })));

const note = { kind: "note" as const, revision: 0, title: "Redis", body: "Cache", folderId: null, tagIds: [] };
async function save(change: NotesChange) {
  const result = await editNotes("a", change);
  assert("id" in result);
  return result;
}

test("folders enforce unique sibling names, prevent cycles and protect nonempty folders", async () => {
  const root = { kind: "folder", parentId: null, name: "Work" } as const;
  const { id } = await save(root);
  assert.deepEqual(await editNotes("a", { ...root, name: "WORK" }), { error: "duplicate" });
  const child = await save({ ...root, parentId: id });
  const leaf = await save({ ...root, parentId: child.id });
  assert.deepEqual(await editNotes("a", { ...root, id, parentId: leaf.id }), { error: "cycle" });
  assert.deepEqual(await editNotes("a", { kind: "deleteFolder", id }), { error: "notEmpty" });
  const item = await save({ ...note, folderId: leaf.id });
  assert.deepEqual(await editNotes("a", { kind: "deleteFolder", id: leaf.id }), { error: "notEmpty" });
  await save({ kind: "deleteNote", id: item.id, revision: 1 });
  await save({ kind: "deleteFolder", id: leaf.id });
  const [deleted] = await db.select().from(notes).where(eq(notes.id, item.id));
  assert(deleted.deletedAt);
  assert.equal(deleted.folderId, null);
  assert.deepEqual((await readNotes("a")).notes, []);
});

test("notes and all linked resources are scoped to one account", async () => {
  const folder = { kind: "folder", parentId: null, name: "Personal" } as const;
  const { id: folderId } = await save(folder);
  const { id: tagId } = await save({ kind: "tag", name: "private" });
  const { id, data } = await save({ ...note, folderId, tagIds: [tagId] });
  assert.deepEqual(await readNotes("b"), { folders: [], tags: [], notes: [], hasSamples: false });
  for (const change of [
    { ...note, folderId }, { ...note, tagIds: [tagId] }, { ...folder, parentId: folderId },
    { ...note, id, revision: 1 }, { kind: "deleteNote", id, revision: 1 },
    { ...folder, id: folderId }, { kind: "deleteFolder", id: folderId },
    { kind: "tag", id: tagId, name: "renamed" }, { kind: "deleteTag", id: tagId },
  ] satisfies NotesChange[]) {
    assert("error" in await editNotes("b", change));
  }
  assert.deepEqual(await readNotes("a"), data);
});

test("concurrent updates keep one winner and reject stale deletion", async () => {
  const { id } = await save(note);
  const first = { ...note, id, revision: 1, title: "A" };
  const results = await Promise.all([editNotes("a", first), editNotes("a", { ...first, title: "B" })]);
  assert.equal(results.filter(r => "id" in r).length, 1);
  assert.deepEqual(results.find(r => "error" in r), { error: "conflict" });
  assert.deepEqual(await editNotes("a", { kind: "deleteNote", id, revision: 1 }), { error: "conflict" });
  await save({ kind: "deleteNote", id, revision: 2 });
  assert.deepEqual(await editNotes("a", { ...first, revision: 2 }), { error: "conflict" });
});

test("tag edits replace associations atomically and deleting a tag preserves notes", async () => {
  const { id: a } = await save({ kind: "tag", name: "Web" });
  const { id: b } = await save({ kind: "tag", name: "Database" });
  assert.deepEqual(await editNotes("a", { kind: "tag", id: b, name: "web" }), { error: "duplicate" });
  const { id, data } = await save({ ...note, tagIds: [a, b] });
  assert.deepEqual(data.notes.find(n => n.id === id)?.tagIds, [a, b].sort());
  const changed = await save({ ...note, id, revision: 1, tagIds: [a] });
  assert.deepEqual(changed.data.notes.find(n => n.id === id)?.tagIds, [a]);
  const removed = await save({ kind: "deleteTag", id: a });
  const saved = removed.data.notes.find(n => n.id === id);
  assert.deepEqual(saved?.tagIds, []);
  assert.equal(saved?.revision, 3);
});

test("simultaneous folder moves cannot place each folder inside the other", async () => {
  const folder = { kind: "folder" as const, parentId: null };
  const { id: a } = await save({ ...folder, name: "A" });
  const { id: b } = await save({ ...folder, name: "B" });
  const results = await Promise.all([
    editNotes("a", { kind: "folder", id: a, name: "A", parentId: b }),
    editNotes("a", { kind: "folder", id: b, name: "B", parentId: a }),
  ]);
  assert.equal(results.filter(r => "id" in r).length, 1);
  assert.deepEqual(results.find(r => "error" in r), { error: "cycle" });
});

test("cleanup preserves edited samples, linked folders and tags, and other accounts", async () => {
  const sample = { userId: "b", sample: true };
  const [root, kept] = await db.insert(noteFolders).values(["Demo", "Personal"].map(name => ({ ...sample, name }))).returning();
  await db.insert(noteFolders).values({ ...sample, name: "Child", parentId: root.id });
  const [tag] = await db.insert(noteTags).values(["Keep", "Unused"].map(name => ({ ...sample, name }))).returning();
  const [item] = await db.insert(notes).values([
    { ...sample, title: "Edited", body: "", folderId: kept.id },
    { ...sample, title: "Unused", body: "", folderId: root.id },
  ]).returning();
  await db.insert(noteTagLinks).values({ userId: "b", tagId: tag.id, noteId: item.id });
  const document = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Cache" }] }] };
  await editNotes("b", { ...note, document, id: item.id, revision: 1, folderId: kept.id, tagIds: [tag.id] });
  const other = await readNotes("a");
  await editNotes("b", { kind: "clearSamples" });
  const result = await readNotes("b");
  assert.equal(result.hasSamples, false);
  assert.deepEqual(result.notes.map(n => n.document), [document]);
  assert.deepEqual(result.tags.map(t => t.id), [tag.id]);
  assert.deepEqual(result.folders.map(f => f.id), [kept.id]);
  assert.deepEqual(await readNotes("a"), other);
});
