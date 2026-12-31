import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, inArray, sql } from "drizzle-orm";
import { account, categories, eventCancellations, events, habits, probes, projects, projectStages, pushSubscriptions, sentReminders, session, tasks, user, userSettings } from "../db/schema.ts";
import type { Locale } from "./i18n/locale.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
process.env.QSTASH_URL = "http://127.0.0.1:1";
const { db } = await import("../db/index.ts");
const { createClearDataActions } = await import("./clear-data.ts");
const { createDefaultCategories, getCategories } = await import("./categories.ts");
const { deliverReminder } = await import("./reminders.ts");
after(() => db.$client.end());

async function setup(t: TestContext, locale: Locale = "en") {
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(user).values(ids.map(id => ({ id, name: "Clear test", email: id + "@example.test" })));
  t.after(() => db.delete(user).where(inArray(user.id, ids)));
  for (const userId of ids) {
    await createDefaultCategories(userId);
    await db.insert(userSettings).values({ userId, locale, reviewTime: "22:15" });
    await db.insert(session).values({ id: crypto.randomUUID(), token: crypto.randomUUID(), userId, expiresAt: new Date("2030-01-01") });
    await db.insert(account).values({ id: crypto.randomUUID(), accountId: userId, providerId: "credential", userId, password: "kept" });
    await db.insert(pushSubscriptions).values({ userId, endpoint: userId, auth: "kept", p256dh: "kept" });
    await db.insert(probes).values({ userId, runId: crypto.randomUUID(), endpoint: userId, scheduledAt: new Date("2028-02-28") });
    await db.insert(sentReminders).values({ userId, key: "kept", endpoint: userId });
    const [project] = await db.insert(projects).values([{ userId, name: "Active", position: 0 }, { userId, name: "Deleted", position: 1, deletedAt: new Date() }]).returning();
    await db.insert(projectStages).values({ projectId: project.id, name: "Stage", position: 0 });
    await db.insert(tasks).values([
      { userId, title: "Open", plannedDate: "2028-02-29", startTime: "09:00", durationMinutes: 30 },
      { userId, title: "Completed", completedAt: new Date() },
      { userId, title: "Deleted", deletedAt: new Date() },
    ]);
    const rows = await db.insert(events).values([
      { userId, title: "Series", date: "2028-02-29", startTime: "10:00", repeatsWeekly: true },
      { userId, title: "Deleted", date: "2028-02-29", startTime: "11:00", deletedAt: new Date() },
    ]).returning();
    await db.insert(eventCancellations).values(rows.map(row => ({ eventId: row.id, date: "2028-03-07" })));
  }
  let refreshed = 0;
  const actions = createClearDataActions({ getUser: async () => ({ id: ids[0] }), revalidate: () => { refreshed++; } });
  return { ids, actions, refreshed: () => refreshed };
}

async function kept(ids: string[]) {
  const rows: unknown[] = [await db.select().from(user).where(inArray(user.id, ids)).orderBy(user.id)];
  for (const table of [account, session, userSettings, pushSubscriptions, probes, sentReminders]) {
    rows.push(await db.select().from(table).where(inArray(table.userId, ids)).orderBy(table.userId));
  }
  return rows;
}

for (const locale of ["en", "vi"] as const) {
  test(`clear deletes only the caller's data and preserves shared categories and habit links (${locale})`, async t => {
    const { ids: [own, other], actions, refreshed } = await setup(t, locale);
    const before = await kept([own, other]);
    const foreignTasks = await db.select().from(tasks).where(eq(tasks.userId, other));
    const foreignEvents = await db.select().from(events).where(eq(events.userId, other));
    const foreignProjects = await db.select().from(projects).where(eq(projects.userId, other));
    const ownProjects = await db.select().from(projects).where(eq(projects.userId, own));
    const [custom] = await db.insert(categories).values({ userId: own, name: "Custom", color: "pink", position: 4 }).returning();
    const ownCategories = await getCategories(own);
    const [habit] = await db.insert(habits).values({
      userId: own, name: "Read", categoryId: custom.id, direction: "build", measure: "check", period: "day", target: "1", startDate: "2028-02-29",
    }).returning();
    const foreignCategories = await getCategories(other);
    const ownEvents = await db.select().from(events).where(eq(events.userId, own));
    assert.deepEqual(await actions.counts(), { ok: true, data: { tasks: 2, appointments: 1, projects: 1 } });
    assert.equal((await actions.clear()).ok, true);
    assert.equal(refreshed(), 1);
    assert.deepEqual(await db.select().from(tasks).where(eq(tasks.userId, own)), []);
    assert.deepEqual(await db.select().from(events).where(eq(events.userId, own)), []);
    assert.deepEqual(await db.select().from(eventCancellations).where(inArray(eventCancellations.eventId, ownEvents.map(row => row.id))), []);
    assert.deepEqual(await db.select().from(tasks).where(eq(tasks.userId, other)), foreignTasks);
    assert.deepEqual(await db.select().from(events).where(eq(events.userId, other)), foreignEvents);
    assert.deepEqual(await getCategories(other), foreignCategories);
    assert.deepEqual(await db.select().from(projects).where(eq(projects.userId, own)), []);
    assert.deepEqual(await db.select().from(projectStages).where(inArray(projectStages.projectId, ownProjects.map(row => row.id))), []);
    assert.deepEqual(await db.select().from(projects).where(eq(projects.userId, other)), foreignProjects);
    assert.deepEqual(await kept([own, other]), before);
    assert.deepEqual(await getCategories(own), ownCategories);
    assert.deepEqual(await db.select().from(habits).where(eq(habits.id, habit.id)), [habit]);
    assert.deepEqual(await actions.counts(), { ok: true, data: { tasks: 0, appointments: 0, projects: 0 } });
  });
}

test("clear rolls every deletion back when deleting projects fails", async t => {
  const { ids: [own], actions, refreshed } = await setup(t);
  const before = await Promise.all([db.select().from(tasks).where(eq(tasks.userId, own)), db.select().from(events).where(eq(events.userId, own)), getCategories(own)]);
  const eventIds = (await db.select({ id: events.id }).from(events).where(eq(events.userId, own))).map(row => row.id);
  const cancellations = await db.select().from(eventCancellations).where(inArray(eventCancellations.eventId, eventIds));
  const name = "clear_fail_" + own.replaceAll("-", "");
  await db.execute(sql.raw(`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.user_id = '${own}' THEN RAISE EXCEPTION 'forced rollback'; END IF; RETURN OLD; END $$`));
  await db.execute(sql.raw(`CREATE TRIGGER ${name} BEFORE DELETE ON projects FOR EACH ROW EXECUTE FUNCTION ${name}()`));
  try {
    assert.deepEqual(await actions.clear(), { ok: false, code: "error", error: "clearDataFailed" });
  } finally {
    await db.execute(sql.raw(`DROP TRIGGER ${name} ON projects`));
    await db.execute(sql.raw(`DROP FUNCTION ${name}()`));
  }
  assert.equal(refreshed(), 0);
  assert.deepEqual(await Promise.all([db.select().from(tasks).where(eq(tasks.userId, own)), db.select().from(events).where(eq(events.userId, own)), getCategories(own)]), before);
  assert.deepEqual(await db.select().from(eventCancellations).where(inArray(eventCancellations.eventId, eventIds)), cancellations);
});

test("unauthenticated clear and counts are refused without touching data", async t => {
  const { ids, actions } = await setup(t);
  const before = await actions.counts();
  const anonymous = createClearDataActions({ getUser: async () => null, revalidate: () => assert.fail("Must not refresh") });
  const denied = { ok: false, code: "unauthenticated", error: "sessionExpired" };
  assert.deepEqual(await anonymous.clear(), denied);
  assert.deepEqual(await anonymous.counts(), denied);
  assert.deepEqual(await actions.counts(), before);
  assert.equal((await kept(ids)).length, 7);
});

test("clear waits for the account lock used by category writes", async t => {
  const { ids: [own], actions } = await setup(t);
  let locked!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { locked = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  const write = db.transaction(async tx => {
    await tx.select().from(user).where(eq(user.id, own)).for("update");
    locked();
    await gate;
    await tx.insert(categories).values({ userId: own, name: "Concurrent", color: "red", position: 4 });
  });
  await ready;
  let settled = false;
  const clearing = actions.clear().then(result => { settled = true; return result; });
  try {
    await new Promise(resolve => setTimeout(resolve, 75));
    assert.equal(settled, false);
  } finally { release(); }
  await write;
  assert.equal((await clearing).ok, true);
  assert.equal((await getCategories(own)).at(-1)?.name, "Concurrent");
});

test("published task and appointment reminders do nothing after a clear", async t => {
  const { ids: [own], actions } = await setup(t);
  const [task] = await db.select().from(tasks).where(eq(tasks.userId, own));
  const [event] = await db.select().from(events).where(eq(events.userId, own));
  assert.equal((await actions.clear()).ok, true);
  let sent = 0;
  for (const message of [{ kind: "task" as const, id: task.id }, { kind: "event" as const, id: event.id }]) {
    assert.equal(await deliverReminder({ ...message, userId: own, date: "2028-02-29", at: "2028-02-29T01:45:00.000Z" }, () => new Date("2028-02-29T01:45:00.000Z"), async () => { sent++; return 201; }), 200);
  }
  assert.equal(sent, 0);
});
