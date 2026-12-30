import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createIsolatedTestDatabase } from "./test-db.ts";
import { user, notes, noteFiles, tasks, taskFiles, journalEntries } from "../db/schema.ts";
import { defaultStorage } from "./storage.ts";

const isolated = await createIsolatedTestDatabase("delete_storage");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
const { deleteStorageFile } = await import("./delete-storage-file.ts");
after(async () => { await db.$client.end(); await isolated.drop(); });

test("storage deletion checks ownership and removes only the requested attachments", async t => {
  await db.insert(user).values(["a","b"].map(id => ({ id, name: id, email: id + "@example.test" })));
  const removed: string[] = [];
  t.mock.method(defaultStorage, "isConfigured", () => true);
  t.mock.method(defaultStorage, "deleteObject", async (key: string) => { removed.push(key); });
  const userId = "a", name = "a.png", day = "2026-12-30";
  const [file] = await db.insert(noteFiles).values({ userId, name, size: 123, mime: "image/png" }).returning();
  const image = { type: "image", attrs: { id: file.id, name, size: 123, mime: file.mime } };
  const text = { type: "paragraph", content: [{ type: "text", text: "Keep" }] };
  for (const content of [[image], [text, image, image]]) {
    await db.insert(notes).values({ userId, title: "", body: name, document: { type: "doc", content } });
  }
  const [task] = await db.insert(tasks).values({ userId, title: "Keep" }).returning();
  const [plan] = await db.insert(taskFiles).values({ userId, taskId: task.id, name, size: 123, type: "image/png", status: "ready", position: 0 }).returning();
  const photo = crypto.randomUUID() + ".jpg";
  await db.insert(journalEntries).values({ userId, day, photos: [photo,"keep.jpg"], body: "Keep" });
  for (const item of [{ app: "Plan", id: plan.id, name }, { app: "Journal", id: photo, name, day }, { app: "Notes", id: file.id, name }] as const) {
    assert.equal(await deleteStorageFile("b", item), "failed");
    assert.equal(await deleteStorageFile("a", item), "deleted");
    assert.equal(await deleteStorageFile("a", item), "failed");
  }
  assert.deepEqual(removed, [`a/${task.id}/${plan.id}`, "journal/"+photo, "notes/"+file.id]);
  const rows = await db.select().from(notes);
  assert.equal(rows.length, 2);
  assert.ok(rows.every(n => n.revision === 2 && !JSON.stringify(n.document).includes(file.id)));
  assert.ok(rows.some(n => n.body.trim() === "Keep"));
  assert.equal((await db.select().from(tasks)).length, 1);
  const [entry] = await db.select().from(journalEntries);
  assert.deepEqual(entry.photos, ["keep.jpg"]);
  assert.equal(entry.body, "Keep");
});
