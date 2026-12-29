import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createIsolatedTestDatabase } from "./test-db.ts";
import { user } from "../db/schema.ts";

const isolated = await createIsolatedTestDatabase("journal");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
after(async () => {
  await db.$client.end();
  await isolated.drop();
});
const { readJournal, editJournal, photoKey } = await import("./journal.ts");
const { purgeOrphanObjects } = await import("./files.ts");
const { defaultStorage } = await import("./storage.ts");
await db.insert(user).values(["a", "b"].map(id => ({ id, name: id, email: id + "@example.test" })));
const day = "2026-12-29";

test("autosave is idempotent, scoped to the account and day, and rejects stale edits", async () => {
  const edit = { body: "One\nTwo", revision: 0 };
  const row = await editJournal("a", day, edit);
  assert.equal(row?.revision, 1);
  assert.deepEqual(await editJournal("a", day, edit), row);
  assert.equal(await editJournal("a", day, { ...edit, body: "old" }), null);
  assert.deepEqual(await readJournal("a", day), row);
  assert.equal((await readJournal("b", day)).body, "");
  assert.equal((await readJournal("a", "2026-12-30")).body, "");
});

test("photo edits survive concurrent text saves and only orphan photos are purged", async () => {
  const date = "2026-11-02";
  await Promise.all([editJournal("a", date, { add: "1.jpg" }), editJournal("a", date, { body: "Day", revision: 0 })]);
  assert.equal(await editJournal("b", date, { remove: "1.jpg" }), null);
  assert.deepEqual(await readJournal("a", date), { body: "Day", revision: 1, photos: ["1.jpg"] });
  const deleted: string[] = [];
  await purgeOrphanObjects({ storage: {
    ...defaultStorage, isConfigured: () => true,
    listAllKeys: async () => ["1.jpg", "2.jpg"].map(id => ({ key: photoKey(id), lastModified: new Date(0) })),
    deleteObject: async key => { deleted.push(key); },
  } });
  assert.deepEqual(deleted, [photoKey("2.jpg")]);
  assert.deepEqual((await editJournal("a", date, { remove: "1.jpg" }))?.photos, []);
});
