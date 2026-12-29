import assert from "node:assert/strict";
import { after, test } from "node:test";
import { user, noteFiles } from "../db/schema.ts";
import { defaultStorage as storage } from "./storage.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";

const isolated = await createIsolatedTestDatabase("note_files");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
after(async () => {
  await db.$client.end();
  await isolated.drop();
});
const { uploadNoteFile, readNoteFile, noteFileKey } = await import("./note-files.ts");
const { editNotes } = await import("./notes.ts");
const { purgeOrphanObjects } = await import("./files.ts");
await db.insert(user).values(["a", "b"].map(id => ({ id, name: id, email: id + "@example.test" })));

function request(file: File) {
  const body = new FormData();
  body.set("file", file);
  return new Request("http://localhost/api/notes/files", { method: "POST", headers: { "X-Orbit-Notes": "a" }, body });
}

test("note uploads validate account, size, type and content before storage", async t => {
  t.mock.method(storage, "isConfigured", () => true);
  const upload = t.mock.method(storage, "signUpload", () => { throw new Error("unexpected upload"); });
  const invalid = new File(["html"], "bad.pdf", { type: "application/pdf" });
  assert.equal((await uploadNoteFile(request(invalid), "b")).status, 403);
  assert.equal((await uploadNoteFile(request(invalid), "a")).status, 400);
  assert.equal((await uploadNoteFile(request(new File(["html"], "test.html", { type: "text/html" })), "a")).status, 415);
  assert.equal((await uploadNoteFile(request(new File([new Uint8Array(4194305)], "big.md")), "a")).status, 413);
  assert.equal(upload.mock.callCount(), 0);
});

test("private uploads survive saves and orphan sweeps, abandoned uploads expire", async t => {
  const data = "%PDF-1.7\nSmall PDF";
  t.mock.method(storage, "isConfigured", () => true);
  t.mock.method(storage, "signUpload", async () => ({ method: "PUT", url: "http://localhost/test", headers: {} }));
  t.mock.method(globalThis, "fetch", async () => new Response(null));
  const get = t.mock.method(storage, "getObjectBytes", async () => new TextEncoder().encode(data));
  const file = new File([data], "tài liệu.pdf", { type: "application/pdf" });
  const attrs = await (await uploadNoteFile(request(file), "a")).json();
  assert.equal(attrs.name, file.name);
  assert.equal((await readNoteFile("b", attrs.id, false)).status, 404);
  assert.equal(get.mock.callCount(), 0);
  const inline = await readNoteFile("a", attrs.id, false);
  assert.match(inline.headers.get("content-disposition")!, /^inline/);
  assert.equal(await inline.text(), data);
  assert.match((await readNoteFile("a", attrs.id, true)).headers.get("content-disposition")!, /^attachment/);
  const change = (type: string, fields = attrs) => ({ kind: "note" as const, revision: 0, title: "Docs", body: file.name,
    document: { type: "doc", content: [{ type, attrs: fields }] }, folderId: null, tagIds: [] });
  assert.deepEqual(await editNotes("b", change("pdf")), { error: "invalid" });
  assert.deepEqual(await editNotes("a", change("image")), { error: "invalid" });
  assert.deepEqual(await editNotes("a", change("pdf", { ...attrs, size: 10 })), { error: "invalid" });
  assert("saved" in await editNotes("a", change("pdf")));
  const abandoned = await (await uploadNoteFile(request(file), "a")).json();
  const now = new Date();
  t.mock.method(storage, "listAllKeys", async () => [attrs, abandoned].map(f => ({ key: noteFileKey(f.id), lastModified: now })));
  const deleted: string[] = [];
  t.mock.method(storage, "deleteObject", async (key: string) => { deleted.push(key); });
  await purgeOrphanObjects({ now: new Date(+now + 86400000), storage });
  assert.deepEqual(deleted, []);
  await purgeOrphanObjects({ now: new Date(+now + 8 * 86400000), storage });
  assert.deepEqual(deleted, [noteFileKey(abandoned.id)]);
  assert.deepEqual(await db.select({ id: noteFiles.id }).from(noteFiles), [{ id: attrs.id }]);
});
