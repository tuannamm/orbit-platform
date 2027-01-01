import assert from "node:assert/strict";
import { after, test } from "node:test";
import { categories, habits, journalEntries, lingoWords, noteFiles, noteFolders, notes, noteTags, noteTagLinks, tasks, user } from "../db/schema.ts";
import { defaultStorage } from "./storage.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";

const isolated = await createIsolatedTestDatabase("clear_apps");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
const { clearAppData } = await import("./clear-app-data.ts");
after(async () => { await db.$client.end(); await isolated.drop(); });

test("clearing each app preserves other accounts, Plan and shared categories", async t => {
  const deleted: string[] = [];
  t.mock.method(defaultStorage, "isConfigured", () => true);
  t.mock.method(defaultStorage, "deleteObject", async (key: string) => { deleted.push(key); });
  for (const userId of ["a", "b"]) {
    await db.insert(user).values({ id: userId, name: userId, email: userId + "@example.test" });
    const [category] = await db.insert(categories).values({ userId, name: "Study", position: 0, color: "teal" }).returning();
    await db.insert(tasks).values({ userId, title: "Keep", categoryId: category.id });
    await db.insert(habits).values({ userId, name: "Read", categoryId: category.id, direction: "build", period: "day", measure: "check", startDate: "2026-01-01", target: "1" });
    await db.insert(journalEntries).values([
      { userId, day: "2026-01-01", photos: [userId + ".jpg"] },
      { userId, day: "2026-01-02", sample: true, body: "Demo" },
    ]);
    const [root] = await db.insert(noteFolders).values({ userId, name: "Root" }).returning();
    const [child] = await db.insert(noteFolders).values({ userId, name: "Child", parentId: root.id }).returning();
    const [tag] = await db.insert(noteTags).values({ userId, name: "Keep" }).returning();
    const [note] = await db.insert(notes).values([
      { userId, title: "Personal", body: "", folderId: child.id },
      { userId, title: "Trash", body: "", deletedAt: new Date() },
      { userId, title: "Demo", body: "", sample: true },
    ]).returning();
    await db.insert(noteTagLinks).values({ userId, noteId: note.id, tagId: tag.id });
    await db.insert(noteFiles).values({ userId, name: "file.jpg", size: 123, mime: "image/jpeg" });
  }
  const [file] = await db.select().from(noteFiles).orderBy(noteFiles.userId);
  await assert.rejects(clearAppData("a", "Notes", "invalid" as "all"));
  await clearAppData("a", "Notes", "sample");
  await clearAppData("a", "Journal", "sample");
  assert.equal((await db.select().from(notes)).length, 5);
  assert.equal((await db.select().from(journalEntries)).length, 3);
  assert.deepEqual(deleted, []);
  await clearAppData("a", "Journal", "all");
  assert.deepEqual(deleted, ["journal/a.jpg"]);
  assert.equal((await db.select().from(notes)).length, 5);
  await clearAppData("a", "Notes", "all");
  assert.deepEqual(deleted, ["journal/a.jpg", "notes/" + file.id]);
  assert.equal((await db.select().from(habits)).length, 2);
  const result = await clearAppData("a", "Habits", "all");
  assert.equal(result.timers.length, 1);
  for (const table of [habits, notes, noteFiles, noteTags, noteFolders, noteTagLinks, journalEntries]) {
    assert.deepEqual(new Set((await db.select().from(table)).map(row => row.userId)), new Set(["b"]));
  }
  assert.equal((await db.select().from(categories)).length, 2);
  assert.equal((await db.select().from(tasks)).length, 2);
});

test("Lingo sample cleanup is empty and full cleanup preserves other accounts and apps", async () => {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a, b].map(id => ({ id, name: id, email: `${id}@example.test` })));
  try {
    await db.insert(lingoWords).values([a, b].map(userId => ({ userId, exam: "ielts" as const, term: "keep", meaning: "meaning", dueOn: "2027-01-01" })));
    await db.insert(tasks).values({ userId: a, title: "Keep Plan" });
    await clearAppData(a, "Lingo", "sample");
    assert.equal((await db.select().from(lingoWords)).filter(row => row.userId === a).length, 1);
    assert.deepEqual(await clearAppData(a, "Lingo", "all"), { timers: [], remaining: 0 });
    assert.equal((await db.select().from(lingoWords)).filter(row => row.userId === a).length, 0);
    assert.equal((await db.select().from(lingoWords)).filter(row => row.userId === b).length, 1);
    assert.equal((await db.select().from(tasks)).filter(row => row.userId === a).length, 1);
  } finally {
    const { eq } = await import("drizzle-orm");
    for (const id of [a, b]) await db.delete(user).where(eq(user.id, id));
  }
});
