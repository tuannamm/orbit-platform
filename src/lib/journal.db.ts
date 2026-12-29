import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createIsolatedTestDatabase } from "./test-db.ts";
import { journalEntries, user } from "../db/schema.ts";

const isolated = await createIsolatedTestDatabase("journal");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
after(async () => {
  await db.$client.end();
  await isolated.drop();
});
const { clearJournalSamples, listJournal, readJournal, editJournal, photoKey } = await import("./journal.ts");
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
  assert.deepEqual(await readJournal("a", date), { mood: null, favorite: false, body: "Day", revision: 1, photos: ["1.jpg"] });
  const deleted: string[] = [];
  await purgeOrphanObjects({ storage: {
    ...defaultStorage, isConfigured: () => true,
    listAllKeys: async () => ["1.jpg", "2.jpg"].map(id => ({ key: photoKey(id), lastModified: new Date(0) })),
    deleteObject: async key => { deleted.push(key); },
  } });
  assert.deepEqual(deleted, [photoKey("2.jpg")]);
  assert.deepEqual((await editJournal("a", date, { remove: "1.jpg" }))?.photos, []);
});

test("calendar and timeline isolate accounts, omit cleared days and search literal text", async () => {
  const id = "b";
  await editJournal(id, day, { body: "100% Orbit", revision: 0 });
  await editJournal(id, day, { favorite: true });
  await editJournal(id, day, { mood: 5 });
  await editJournal(id, "2026-12-28", { mood: 3 });
  await editJournal(id, "2026-12-27", { add: "pic.jpg" });
  await editJournal(id, "2026-12-26", { mood: null });
  await editJournal(id, "2026-11-30", { body: "Orbit", revision: 0 });
  const { rows } = await listJournal(id, { month: "2026-12" });
  assert.deepEqual(rows.map(r => r.day), [day, "2026-12-28", "2026-12-27"]);
  assert.equal(rows[0].mood, 5);
  assert.equal(rows[2].photoCount, 1);
  assert.equal((await listJournal(id, { query: "% orbit" })).rows.length, 1);
  assert.equal((await listJournal(id, { favorites: true })).rows.length, 1);
  assert.equal((await listJournal(id, { before: day, query: "ORBIT" })).rows.length, 1);
  await editJournal(id, day, { favorite: false });
  assert.equal((await listJournal(id, { favorites: true })).rows.length, 0);
});

test("timeline pages never repeat or skip a day across month boundaries", async () => {
  const id = "a";
  for (let i = 1; i <= 31; i++) {
    await editJournal(id, "2026-10-" + String(i).padStart(2, "0"), { mood: 4 });
  }
  const first = await listJournal(id, {});
  const next = await listJournal(id, { before: first.rows.at(-1)?.day });
  assert.equal(first.more, true);
  assert.equal(next.more, false);
  assert.deepEqual(next.rows.map(r => r.day), ["2026-10-02", "2026-10-01"]);
  assert.equal((await listJournal(id, { month: "2026-10" })).rows.length, 31);
});

test("sample cleanup keeps edited entries, personal entries and other accounts", async () => {
  const sample = { userId: "a", day: "2025-10-01", body: "Demo", sample: true, revision: 1 };
  await db.insert(journalEntries).values([sample, { ...sample, userId: "b" },
    { ...sample, day: "2025-10-02" }, { ...sample, day: "2025-10-03" }]);
  await editJournal("a", "2025-10-02", { body: "Personal", revision: 1 });
  await editJournal("a", "2025-10-03", { add: "personal.jpg" });
  assert.deepEqual(await clearJournalSamples("a"), [{ day: sample.day }]);
  assert.equal((await readJournal("a", "2025-10-02")).body, "Personal");
  assert.equal((await readJournal("b", sample.day)).body, "Demo");
  assert.deepEqual((await readJournal("a", "2025-10-03")).photos, ["personal.jpg"]);
  assert.deepEqual(await clearJournalSamples("a"), []);
});
