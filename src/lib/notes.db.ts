import assert from "node:assert/strict";
import { after, test } from "node:test";
import { eq } from "drizzle-orm";
import { notes, user, noteFolders, noteTags, noteTagLinks, noteFiles } from "../db/schema.ts";
import type { NotesChange } from "./notes-types.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";

const isolated = await createIsolatedTestDatabase("notes");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
after(async () => {
  await db.$client.end();
  await isolated.drop();
});
const { readNotes, editNotes, readNote, notePage, readNoteLinks, noteSuggestions } = await import("./notes.ts");
await db.insert(user).values(["a", "b"].map(id => ({ id, name: id, email: id + "@example.test" })));

const note = { kind: "note" as const, revision: 0, title: "Redis", body: "Cache", folderId: null, tagIds: [] };
async function save(change: NotesChange) {
  const result = await editNotes("a", change);
  assert("id" in result);
  return { ...result, data: await readNotes("a") };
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
  assert.deepEqual(await readNotes("b"), { folders: [], tags: [], notes: [], hasSamples: false, total: 0 });
  for (const change of [
    { ...note, folderId }, { ...note, tagIds: [tagId] }, { ...folder, parentId: folderId },
    { ...note, id, revision: 1 }, { kind: "deleteNote", id, revision: 1 },
    { ...folder, id: folderId }, { kind: "deleteFolder", id: folderId },
    { kind: "tag", id: tagId, name: "renamed" }, { kind: "deleteTag", id: tagId },
  ] satisfies NotesChange[]) {
    assert("error" in await editNotes("b", change));
  }
  await db.insert(notes).values({ userId: "b", id, title: "Same sample ID", body: "" });
  assert.deepEqual((await readNote("b", id))?.tagIds, []);
  assert.deepEqual((await notePage("b", { query: "sample", filters: {}, offset: 0 })).notes[0].tagIds, []);
  await db.delete(notes).where(eq(notes.userId, "b"));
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
  assert.deepEqual((await readNote("b", item.id))?.document, document);
  assert.deepEqual(result.tags.map(t => t.id), [tag.id]);
  assert.deepEqual(result.folders.map(f => f.id), [kept.id]);
  assert.deepEqual(await readNotes("a"), other);
});

test("paginated previews never include rich content, SQL finds distant matches and autosave only returns one note", async () => {
  const body = "x".repeat(10000) + " Đồng bộ dữ liệu";
  await db.insert(notes).values(Array.from({ length: 35 }, (_, i) => ({ userId: "b", title: "Page " + i, body })));
  const result = await editNotes("b", { ...note, title: "Đồng bộ", body: "EXPLAIN ANALYZE SELECT * FROM orders" });
  assert("saved" in result && !("data" in result) && !("body" in result.saved));
  assert.equal(await readNote("a", result.id), null);
  const page = await readNotes("b");
  assert.equal(page.notes.length, 30);
  assert(page.notes.every(n => !("document" in n) && n.body.length <= 240));
  const request = { offset: 0, query: "dong bo", filters: {} };
  const first = await notePage("b", request);
  assert.equal(first.total, 36);
  assert.equal(first.notes[0].id, result.id);
  assert(first.notes[1].body.includes("Đồng bộ"));
  assert.equal((await readNote("b", first.notes[1].id))?.body, body);
  const next = await notePage("b", { ...request, offset: 30 });
  assert.equal(new Set([...first.notes,...next.notes].map(n => n.id)).size, 36);
  assert.equal((await notePage("b", { ...request, query: "has:code" })).total, 1);
});

test("SQL filters respect account, folder hierarchy, tags, code marks and deleted notes", async () => {
  const root = await save({ kind: "folder", name: "Research", parentId: null });
  const folder = await save({ kind: "folder", name: "SQL", parentId: root.id });
  const tag = await save({ kind: "tag", name: "indexing" });
  const document = { type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "Cache" }] }] };
  const row = await save({ ...note, document, folderId: folder.id, tagIds: [tag.id] });
  const request = { query: "in:Research #indexing has:code cache", offset: 0, filters: { from: "2000-01-01" } };
  assert.deepEqual((await notePage("a", request)).notes.map(n => n.id), [row.id]);
  assert.equal((await notePage("b", request)).total, 0);
  await save({ kind: "deleteNote", id: row.id, revision: 1 });
  assert.equal((await notePage("a", request)).total, 0);
  assert.equal(await readNote("a", row.id), null);
});

test("WikiLinks resolve active notes by account and ID, once per direction", async () => {
  const doc = (...ids: string[]) => ({ type: "doc", content: [{ type: "blockquote", content: [
    { type: "paragraph", content: ids.map(id => ({ type: "wikiLink", attrs: { id, label: "Old title" } })) },
  ] }] });
  const source = await save({ ...note, title: "Source" });
  const target = await save({ ...note, title: "Đường dẫn", document: doc(source.id, source.id) });
  const other = await editNotes("b", { ...note, title: "Đường dẫn", document: doc(source.id) });
  assert("id" in other);
  await db.insert(notes).values({ userId: "b", id: target.id, title: "Private", body: "", document: doc(source.id) });
  await save({ ...note, title: "Source", id: source.id, revision: 1, document: doc(source.id, target.id, target.id, other.id) });
  const linked = [{ id: target.id, title: "Đường dẫn" }];
  assert.deepEqual(await readNoteLinks("a", source.id), { incoming: linked, outgoing: linked });
  assert.equal(await readNoteLinks("b", source.id), null);
  assert.deepEqual(await noteSuggestions("a", "DUONG dan", source.id), linked);
  assert.deepEqual(await noteSuggestions("a", "Đường", target.id), []);
  await db.insert(notes).values(Array.from({ length: 9 }, (_, i) => ({ userId: "b", title: "Candidate " + i, body: "" })));
  assert.equal((await noteSuggestions("b", "", "")).length, 8);
  await save({ kind: "deleteNote", id: target.id, revision: 1 });
  assert.equal(await readNoteLinks("a", target.id), null);
  assert.deepEqual(await readNoteLinks("a", source.id), { incoming: [], outgoing: [] });
  assert.deepEqual(await noteSuggestions("a", "duong", source.id), []);
});

test("moving notes preserves full content and rejects stale, foreign and cyclic moves", async () => {
  const parent = await save({ kind: "folder", name: "Destination", parentId: null });
  const child = await save({ kind: "folder", name: "Source", parentId: null });
  const body = "long text ".repeat(100);
  const item = await save({ ...note, body });
  const move = { kind: "moveNote", id: item.id, revision: 1, folderId: child.id } as const;
  await save(move);
  assert.equal((await readNote("a", item.id))?.body, body);
  assert.equal((await readNote("a", item.id))?.folderId, child.id);
  assert.deepEqual(await editNotes("a", { ...move, folderId: null }), { error: "conflict" });
  assert.deepEqual(await editNotes("b", { ...move, revision: 2, folderId: null }), { error: "conflict" });
  await save({ kind: "moveFolder", id: child.id, parentId: parent.id });
  assert.deepEqual(await editNotes("a", { kind: "moveFolder", id: parent.id, parentId: child.id }), { error: "cycle" });
});

test("manual note order survives edits and only accepts active notes in this account", async () => {
  const folderId = (await save({ kind: "folder", name: "Ordered", parentId: null })).id;
  const a = (await save({ ...note, folderId })).id;
  const b = (await save({ ...note, folderId })).id;
  const order = async () => (await notePage("a", { filter: { kind: "folder", id: folderId }, offset: 0 })).notes.map(n => n.id);
  const move = { kind: "reorderNote", id: a, target: b, after: false } as const;
  await save(move);
  await save({ ...note, folderId, id: b, revision: 1, title: "Edited" });
  assert.deepEqual(await order(), [a, b]);
  await save({ ...move, after: true });
  assert.deepEqual(await order(), [b, a]);
  assert.deepEqual(await editNotes("b", move), { error: "conflict" });
  await save({ kind: "deleteNote", id: b, revision: 2 });
  assert.deepEqual(await editNotes("a", move), { error: "conflict" });
});

test("folder order is scoped to siblings, survives renaming and keeps descendants attached", async () => {
  const create = async (name: string, parentId: string | null = null) =>
    (await save({ kind: "folder", name, parentId })).id;
  const parent = await create("Order test");
  const a = await create("A", parent);
  const b = await create("B", parent);
  const child = await create("Child", b);
  const move = { kind: "reorderFolder", id: b, target: a, after: false } as const;
  await save(move);
  await save({ kind: "folder", id: b, name: "Z", parentId: parent });
  const rows = (await readNotes("a")).folders;
  assert.deepEqual(rows.filter(f => f.parentId === parent).map(f => f.id), [b, a]);
  assert.equal(rows.find(f => f.id === child)?.parentId, b);
  assert.deepEqual(await editNotes("a", { ...move, target: child }), { error: "conflict" });
  assert.deepEqual(await editNotes("b", move), { error: "conflict" });
  const restored = await save({ ...move, after: true });
  assert.deepEqual(restored.data.folders.filter(f => f.parentId === parent).map(f => f.id), [a, b]);
});


test("linked images round trip, join the image filter and never enter file cleanup", async t => {
  const { parseNotesChange } = await import("./notes-input.ts");
  const { defaultStorage } = await import("./storage.ts");
  const { deleteStorageFile } = await import("./delete-storage-file.ts");
  const { pruneNoteFiles } = await import("./note-files.ts");
  const removed = t.mock.method(defaultStorage, "deleteObject", async () => {});
  t.mock.method(defaultStorage, "isConfigured", () => true);
  const requested = t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected image fetch"); });
  const [file] = await db.insert(noteFiles).values({ userId: "a", name: "photo.png", mime: "image/png", size: 123 }).returning();
  const url = "https://example.com/" + file.id + ".png?original=1#photo";
  const document = { type: "doc", content: [{ type: "blockquote", content: [{ type: "imageLink", attrs: { url } }] }] };
  const change = parseNotesChange({ ...note, title: "Linked image", document });
  assert(change);
  const linked = await save(change);
  assert.deepEqual((await readNote("a", linked.id))?.document, document);
  assert.equal((await db.select().from(noteFiles)).length, 1);
  const uploaded = await save({ ...note, title: "Uploaded image", document: { type: "doc", content: [
    { type: "image", attrs: { id: file.id, name: file.name, mime: file.mime, size: file.size } },
  ] } });
  assert.deepEqual(new Set((await notePage("a", { query: "has:image", offset: 0, filters: {} })).notes.map(n => n.id)),
    new Set([linked.id, uploaded.id]));
  assert.equal((await notePage("b", { query: "has:image", offset: 0, filters: {} })).total, 0);
  await pruneNoteFiles(Date.now() + 8 * 86400000);
  assert.equal(removed.mock.callCount(), 0);
  assert.equal(await deleteStorageFile("a", { app: "Notes", id: file.id, name: file.name }), "deleted");
  assert.equal(removed.mock.callCount(), 1);
  const saved = await readNote("a", linked.id);
  assert.deepEqual(saved?.document, document);
  assert.equal(saved?.revision, 1);
  await save({ ...note, id: linked.id, revision: 1, document: { type: "doc", content: [{ type: "paragraph" }] } });
  await save({ kind: "deleteNote", id: linked.id, revision: 2 });
  await pruneNoteFiles(Date.now() + 8 * 86400000);
  assert.equal(removed.mock.callCount(), 1);
  assert.equal(requested.mock.callCount(), 0);
});
