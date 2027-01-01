import assert from "node:assert/strict";
import { after, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { eventCancellations, eventCompletions, events, lingoWords, tasks, user } from "../db/schema.ts";
import { exportData, exportResponse, exportLingoData, exportLingoResponse } from "./export.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) throw Error("Local TEST_DATABASE_URL required");
process.env.DATABASE_URL = url;
const { db } = await import("../db/index.ts");
after(() => db.$client.end());

test("exports only selected active data for the account", async (t) => {
  const a = crypto.randomUUID(), b = crypto.randomUUID(), empty = crypto.randomUUID();
  await db.insert(user).values([a, b, empty].map(id => ({ id, name: id, email: `${id}@example.test` })));
  t.after(async () => { for (const id of [a, b, empty]) await db.delete(user).where(eq(user.id, id)); });
  await db.execute(sql`alter table tasks add column export_test_secret text default 'secret-column-value'`);
  t.after(async () => { await db.execute(sql`alter table tasks drop column export_test_secret`); });
  await db.insert(tasks).values([{ userId: a, title: "Việc tiếng Việt", notes: "Một\nHai", completedAt: new Date("2026-12-24T18:00:00Z") }, { userId: a, title: "deleted", deletedAt: new Date() }, { userId: b, title: "other user" }]);
  const [event] = await db.insert(events).values({ userId: a, title: "Họp", location: "Nhà\nTầng 2", date: "2026-12-25", startTime: "09:00", repeatsWeekly: true }).returning();
  const [deleted] = await db.insert(events).values({ userId: a, title: "deleted event", date: "2026-12-25", startTime: "09:00", deletedAt: new Date() }).returning();
  await db.insert(eventCompletions).values({ eventId: event.id, date: "2026-12-25" });
  await db.insert(eventCancellations).values([{ eventId: event.id, date: "2027-01-01" }, { eventId: deleted.id, date: "2026-12-25" }]);
  await db.execute(sql`insert into tasks (user_id, title) select ${a}, 'bulk' from generate_series(1, 5000)`);
  const data = await exportData(a, new Date("2026-12-24T18:00:00Z"));
  assert.equal(data.formatVersion, 4);
  assert.equal(data.exportedAt, "2026-12-25T01:00:00.000+07:00");
  assert.equal(data.tasks.length, 5001);
  assert.equal(data.tasks.find(x => x.title === "Việc tiếng Việt")?.notes, "Một\nHai");
  assert.equal(data.tasks.find(x => x.title === "Việc tiếng Việt")?.completedAt, "2026-12-25T01:00:00.000+07:00");
  assert.equal(data.events.length, 1);
  assert.deepEqual(data.events[0].completedDates, ["2026-12-25"]);
  assert.deepEqual(data.events[0].cancelledDates, ["2027-01-01"]);
  assert.equal(data.events[0].location, "Nhà\nTầng 2");
  assert.equal(data.events[0].startTime, "09:00:00");
  const json = JSON.stringify(data);
  for (const forbidden of [a, b, "other user", "deleted event", "secret-column-value", "userId", "deletedAt"]) assert.equal(json.includes(forbidden), false);
  const emptyData = await exportData(empty);
  assert.deepEqual([emptyData.tasks, emptyData.events], [[], []]);
});

test("HTTP response rejects expired sessions and hides database failures", async () => {
  const expired = await exportResponse(async () => null, async () => { throw Error("should not run"); });
  assert.equal(expired.status, 401);
  assert.equal(expired.headers.get("cache-control"), "no-store");
  const failed = await exportResponse(async () => ({ id: "a" }), async () => { throw Error("private database detail"); });
  assert.equal(failed.status, 500);
  assert.equal(await failed.text(), "Export failed");
  assert.equal(failed.headers.get("cache-control"), "no-store");
});

test("a concurrent commit between reads does not change the export snapshot", async (t) => {
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name: "Snapshot", email: `${id}@example.test` });
  t.after(() => db.delete(user).where(eq(user.id, id)));
  const [event] = await db.insert(events).values({ userId: id, title: "Before", date: "2026-12-25", startTime: "09:00", repeatsWeekly: true }).returning();
  const client = await db.$client.connect();
  try {
    await client.query("begin");
    await client.query("lock table events in access exclusive mode");
    const exporting = exportData(id);
    let blocked = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = await db.$client.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query like '%from \"events\"%' and pid <> pg_backend_pid()");
      if (result.rowCount) { blocked = true; break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(blocked, true, "export must be blocked on the second read");
    await client.query("update events set title = $1 where id = $2", ["After", event.id]);
    await client.query("insert into event_cancellations (event_id, date) values ($1, $2)", [event.id, "2027-01-01"]);
    await client.query("commit");
    const result = await exporting;
    assert.equal(result.events[0].title, "Before");
    assert.deepEqual(result.events[0].cancelledDates, []);
  } finally {
    await client.query("rollback");
    client.release();
  }
});

test("a failing query is logged without its title or SQL", async () => {
  const messages: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { messages.push(args.join(" ")); };
  try {
    const result = await exportResponse(async () => ({ id: "x" }), async () => {
      await db.execute(sql`select ${"private title"} from nonexistent_export_table`);
      throw Error("unreachable");
    });
    assert.equal(result.status, 500);
    assert.equal(await result.text(), "Export failed");
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^\[export\]/);
    assert.doesNotMatch(messages[0], /private title|nonexistent_export_table|select/i);
  } finally {
    console.error = original;
  }
});

test("Lingo exports only account words, includes images, and names the private download", async t => {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a, b].map(id => ({ id, name: id, email: `${id}@example.test` })));
  t.after(async () => { for (const id of [a, b]) await db.delete(user).where(eq(user.id, id)); });
  await db.insert(lingoWords).values([
    { userId: a, exam: "hsk", term: "你好", meaning: "xin chào", dueOn: "2027-01-01", imageUrl: "https://example.com/image.png" },
    { userId: b, exam: "ielts", term: "private", meaning: "private", dueOn: "2027-01-01" },
  ]);
  const data = await exportLingoData(a, new Date("2026-12-31T18:00:00Z"));
  assert.equal(data.formatVersion, 2);
  assert.equal(data.exportedAt, "2027-01-01T01:00:00.000+07:00");
  assert.equal(data.words.length, 1);
  assert.equal(data.words[0].imageUrl, "https://example.com/image.png");
  assert.equal(JSON.stringify(data).includes("userId"), false);
  assert.equal(JSON.stringify(data).includes("private"), false);
  const response = await exportLingoResponse(async () => ({ id: a }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("content-disposition")!, /^attachment; filename="orbit-lingo-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.equal((await response.json()).words.length, 1);
  assert.equal((await exportLingoResponse(async () => null)).status, 401);
  assert.equal("words" in await exportData(a), false);
});
