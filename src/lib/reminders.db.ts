import assert from "node:assert/strict";
import { after, test } from "node:test";
import { user, projects, pushSubscriptions, tasks, events, eventCancellations, userSettings } from "../db/schema.ts";
import { eq } from "drizzle-orm";
import { createIsolatedTestDatabase } from "./test-db.ts";
const isolated = await createIsolatedTestDatabase("reminders");
process.env.DATABASE_URL = isolated.databaseUrl;
process.env.QSTASH_URL = "http://127.0.0.1:1";
const { db } = await import("../db/index.ts");
const { deliverReminder, scheduleUser, planOnOpen, daily } = await import("./reminders.ts");

after(async () => {
  await db.$client.end();
  await isolated.drop();
});

test("delivery rechecks scoped rows, retries only failures and skips accepted devices", async (t) => {
  const userId = crypto.randomUUID(),
    other = crypto.randomUUID();
  const date = "2028-02-29",
    now = new Date("2028-02-28T16:40:00Z");
  await db.insert(user).values([userId, other].map((id) => ({ id, name: "Test", email: id + "@example.test" })));
  t.after(async () => {
    for (const id of [userId, other]) await db.delete(user).where(eq(user.id, id));
  });
  const base = { userId, title: "test", startTime: "00:10", travelMinutes: 15, durationMinutes: 30 };
  const [task] = await db
    .insert(tasks)
    .values({ ...base, plannedDate: date })
    .returning();
  const [event] = await db
    .insert(events)
    .values({ ...base, date, repeatsWeekly: true })
    .returning();
  const m = { kind: "task" as const, id: task.id, date, at: now.toISOString(), userId };
  const fail = async () => {
    throw Error("offline");
  };
  assert.deepEqual(await scheduleUser(userId, now, undefined, fail), {});
  const devices = [userId, userId, other].map((userId) => ({
    userId,
    endpoint: crypto.randomUUID(),
    auth: "a",
    p256dh: "p",
  }));
  await db.insert(pushSubscriptions).values(devices);
  assert.deepEqual(await scheduleUser(userId, now, undefined, fail), { reminderWarning: true });
  const planned: unknown[] = [];
  await scheduleUser(userId, now, undefined, async (message) => {
    planned.push(message);
  });
  assert.equal(planned.length, 2);
  assert.ok(
    planned.some(
      (x) =>
        JSON.stringify(x) === JSON.stringify({ kind: "task", id: task.id, date, at: now.toISOString(), userId }),
    ),
  );
  // Simulate a crash after the database commit and before publication.
  await db.update(tasks).set({ startTime: "08:10" }).where(eq(tasks.id, task.id));
  const repaired: string[] = [];
  const publish = async (msg: { at: string; userId: string; kind: string }) => {
    if (msg.userId === userId && msg.kind === "task") repaired.push(msg.at);
  };
  const next = new Date(+now + 6 * 3600000);
  assert.equal(await daily(next, publish), 200);
  assert.deepEqual(repaired, ["2028-02-29T00:40:00.000Z"]);
  await db.update(tasks).set({ startTime: "09:10" }).where(eq(tasks.id, task.id));
  let checks = 0;
  const existingSchedule = async () => {
    checks++;
    return false;
  };
  assert.deepEqual(await planOnOpen(userId, next, fail, existingSchedule), { reminderWarning: true });
  await Promise.all(Array.from({ length: 8 }, () => planOnOpen(userId, next, publish, existingSchedule)));
  assert.equal(repaired.length, 2);
  await db.update(tasks).set({ startTime: "10:10" }).where(eq(tasks.id, task.id));
  await planOnOpen(userId, new Date(+next + 3 * 3600000 - 1), publish, existingSchedule);
  assert.equal(checks, 2);
  assert.equal(repaired.length, 2);
  const eligible = new Date(+next + 3 * 3600000);
  assert.deepEqual(await planOnOpen(userId, eligible, publish, fail), { reminderWarning: true });
  assert.deepEqual(await planOnOpen(userId, eligible, publish, existingSchedule), {});
  assert.equal(checks, 3);
  assert.equal(repaired.length, 4);
  await db.update(tasks).set({ startTime: "00:10" }).where(eq(tasks.id, task.id));
  let calls = 0;
  const send = async (sub: (typeof devices)[number], payload: { ttl: number }) => {
    assert.equal(payload.ttl, 35 * 60);
    calls++;
    assert.equal(sub.userId, userId);
    return sub.endpoint === devices[1].endpoint && calls <= 2 ? 503 : 201;
  };
  const deliver = (message = m) => deliverReminder(message, () => now, send);
  await deliver({ ...m, userId: other });
  await db.update(userSettings).set({ enabled: false }).where(eq(userSettings.userId, userId));
  await deliver();
  await db.update(userSettings).set({ enabled: true, reviewTime: "21:00" }).where(eq(userSettings.userId, userId));
  await deliverReminder(
    { userId, kind: "review", date: "2028-02-28", at: "2028-02-28T15:30:00.000Z" },
    () => now,
    send,
  );
  for (const patch of [
    { startTime: "01:00" },
    { startTime: "00:10", completedAt: now },
    { completedAt: null, deletedAt: now },
  ]) {
    await db.update(tasks).set(patch).where(eq(tasks.id, task.id));
    await deliver();
  }
  await db.insert(eventCancellations).values({ eventId: event.id, date });
  await deliverReminder({ ...m, kind: "event", id: event.id }, () => now, send);
  assert.equal(calls, 0);
  await db.update(tasks).set({ deletedAt: null }).where(eq(tasks.id, task.id));
  assert.equal(await deliver(), 500);
  assert.deepEqual(await Promise.all([deliver(), deliver(), deliver()]), [200, 200, 200]);
  assert.ok(calls >= 3 && calls <= 5);
  const accepted = calls;
  await deliver();
  assert.equal(calls, accepted);
  let reviews = 0;
  for (const [reviewTime, at] of [
    ["21:00", "14:00"],
    ["22:00", "15:00"],
  ]) {
    await db.update(userSettings).set({ reviewTime }).where(eq(userSettings.userId, userId));
    const review = { userId, kind: "review" as const, date, at: date + "T" + at + ":00.000Z" };
    await deliverReminder(
      review,
      () => new Date(review.at),
      async () => {
        reviews++;
        return 201;
      },
    );
  }
  assert.equal(reviews, 0);
  const { createActions } = await import("./day.ts");
  const actions = createActions({ getUser: async () => ({ id: userId }), now: () => now, revalidate() {} });
  const form = new FormData();
  form.set("title", "edited");
  process.env.BETTER_AUTH_URL = "http://127.0.0.1:8575";
  process.env.QSTASH_URL = "http://127.0.0.1:1";
  const published: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    published.push(options);
    throw Error("offline");
  });
  assert.deepEqual(await actions.updateTask(task.id, form), { ok: true });
  assert.equal(published.length, 0);
  form.set("startTime", "00:12");
  assert.deepEqual(await actions.updateTask(task.id, form), { ok: true, reminderWarning: true });
  assert.equal(published.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(String(published[0].body))).sort(), [
    "at",
    "date",
    "id",
    "kind",
    "userId",
  ]);
  assert.ok(published[0].signal instanceof AbortSignal);
  const [saved] = await db.select().from(tasks).where(eq(tasks.id, task.id));
  assert.equal(saved.startTime, "00:12:00");
  assert.deepEqual(await actions.setTaskDone(task.id, true), { ok: true });
  assert.equal(published.length, 1);
  assert.deepEqual(await actions.setTaskDone(task.id, false), { ok: true, reminderWarning: true });
  assert.deepEqual(await actions.setTaskDone(task.id, false), { ok: true });
  assert.equal(published.length, 2);
  assert.deepEqual(await actions.restoreOccurrence(event.id, date), { ok: true, reminderWarning: true });
  assert.equal(published.length, 3);
  const retry = new FormData();
  retry.set("title", "duplicate");
  retry.set("id", task.id);
  retry.set("durationMinutes", "30");
  assert.deepEqual(await actions.addTask(retry), { ok: true, reminderWarning: true });
  retry.set("id", event.id);
  retry.set("date", date);
  retry.set("startTime", "00:10");
  assert.deepEqual(await actions.addEvent(retry), { ok: true, reminderWarning: true });
  const { createReviewActions } = await import("./review.ts");
  const reviewActions = createReviewActions({
    getUser: async () => ({ id: userId }),
    revalidate() {},
    now: () => now,
  });
  assert.deepEqual(
    await reviewActions.addUrgent({ id: task.id, title: "test", durationMinutes: 30, displaced: [] }),
    { ok: true, data: { undo: null }, reminderWarning: true },
  );
  assert.equal(published.length, 6);
  const eventMessage = { ...m, kind: "event" as const, id: event.id };
  assert.ok((await actions.setEventDone(event.id, date, true)).ok);
  const callsBefore = calls;
  await deliverReminder(eventMessage, () => now, send);
  assert.equal(calls, callsBefore);
  assert.ok((await actions.setEventDone(event.id, date, false)).ok);
  await deliverReminder(
    eventMessage,
    () => now,
    async (sub) => {
      if (sub.endpoint === devices[0].endpoint)
        await db
          .update(pushSubscriptions)
          .set({ auth: "rotated" })
          .where(eq(pushSubscriptions.endpoint, sub.endpoint));
      return 404;
    },
  );
  const active = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  assert.equal(active.length, 1);
  assert.equal(active[0].auth, "rotated");
  await deliverReminder(
    { ...m, kind: "event", id: event.id },
    () => now,
    async () => 410,
  );
  assert.equal((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).length, 0);
});

test("the next six-hour run republishes an accepted reminder even if the provider lost it", async t => {
  const userId = crypto.randomUUID();
  await db.insert(user).values({ id: userId, name: "Test", email: userId + "@example.test" });
  t.after(async () => { await db.delete(user).where(eq(user.id, userId)); });
  await db.insert(pushSubscriptions).values({ userId, endpoint: userId, auth: "a", p256dh: "p" });
  const [task] = await db.insert(tasks).values({
    userId, title: "test", plannedDate: "2028-03-01", startTime: "14:00", durationMinutes: 30,
  }).returning();
  const attempts: string[] = [];
  for (const time of ["2028-02-29T17:00Z", "2028-03-01T02:00Z"]) {
    assert.equal(await daily(new Date(time), async message => {
      if (message.kind === "task" && message.id === task.id) attempts.push(message.at);
    }), 200);
  }
  assert.deepEqual(attempts, ["2028-03-01T06:45:00.000Z", "2028-03-01T06:45:00.000Z"]);
});

test("ten slow callbacks release the pool for a save and check time after reads", async (t) => {
  const userId = crypto.randomUUID();
  await db.insert(user).values({ id: userId, name: "Test", email: userId + "@example.test" });
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId));
  });
  await db.insert(pushSubscriptions).values({ userId, endpoint: userId, auth: "a", p256dh: "p" });
  const [row] = await db
    .insert(tasks)
    .values({ userId, title: "test", plannedDate: "2028-01-01", startTime: "10:00", durationMinutes: 30 })
    .returning();
  const m = { userId, kind: "task" as const, date: "2028-01-01", at: "2028-01-01T02:45:00.000Z", id: row.id };
  const start = new Date(m.at);
  const tags = new Set<string>();
  let calls = 0;
  const first = Promise.withResolvers<void>();
  const jobs = Array.from({ length: 10 }, () =>
    deliverReminder(
      m,
      () => start,
      async (_, payload) => {
        tags.add(payload.tag);
        calls++;
        first.resolve();
        await new Promise((resolve) => setTimeout(resolve, 300));
        return 201;
      },
    ),
  );
  await first.promise;
  await new Promise((resolve) => setTimeout(resolve, 50));
  const busy = db.$client.totalCount - db.$client.idleCount;
  const before = Date.now();
  const { createActions } = await import("./day.ts");
  const form = new FormData();
  form.set("title", "updated");
  const result = await createActions({ getUser: async () => ({ id: userId }), revalidate() {} }).updateTask(
    row.id,
    form,
  );
  const elapsed = Date.now() - before;
  assert.deepEqual(await Promise.all(jobs), Array(10).fill(200));
  t.diagnostic(`slow callbacks: busy=${busy} saveMs=${elapsed} calls=${calls} tags=${tags.size}`);
  assert.equal(busy, 0);
  assert.deepEqual(result, { ok: true });
  assert.equal(tags.size, 1);
  const late = { userId, kind: "review" as const, date: m.date, at: "2028-01-01T15:30:00.000Z" };
  let clock = new Date("2028-01-01T19:59:59.999Z");
  const waiting = deliverReminder(
    late,
    () => clock,
    async () => {
      throw Error("expired");
    },
  );
  clock = new Date("2028-01-01T20:00:00Z");
  assert.equal(await waiting, 200);
});

for (const count of [10, 30]) test(`weekly quota and concurrency for ${count} timed items per day`, async (t) => {
  const userId = crypto.randomUUID();
  await db.insert(user).values({ id: userId, name: "Test", email: userId + "@example.test" });
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId));
  });
  await db.insert(pushSubscriptions).values({ userId, endpoint: userId, auth: "a", p256dh: "p" });
  await db.insert(tasks).values(
    Array.from({ length: 9 * count }, (_, i) => ({
      userId,
      title: "test",
      plannedDate: "2028-03-0" + (1 + Math.floor(i / count)),
      startTime: "10:00",
      durationMinutes: 30,
    })),
  );
  const totals = Array<number>(7).fill(0);
  let busy = 0,
    peak = 0;
  for (let hour = 0; hour < 168; hour++) {
    const now = new Date(Date.parse("2028-02-29T17:00Z") + hour * 3600000);
    const day = Math.floor(hour / 24);
    await planOnOpen(userId, now, async () => { totals[day]++; });
    if (hour % 6 !== 3) continue;
    totals[day]++;
    await scheduleUser(userId, now, undefined, async () => {
      totals[day]++;
      peak = Math.max(peak, ++busy);
      await new Promise((resolve) => setTimeout(resolve, 1));
      busy--;
    });
  }
  t.diagnostic(`items=${count} totals=${totals} peak=${peak}`);
  assert.ok(peak <= 16);
  assert.deepEqual(totals, Array(7).fill((4 + 8) * (2 * count) + 4));
});

test("delivery reads current account locale after scheduling and old writers retain locale", async t => {
  const userId = crypto.randomUUID();
  await db.insert(user).values({ id: userId, name: "Locale test", email: userId + "@example.test" });
  t.after(() => db.delete(user).where(eq(user.id, userId)));
  const endpoint = crypto.randomUUID();
  await db.insert(pushSubscriptions).values({ userId, endpoint, auth: "a", p256dh: "p" });
  const date = "2028-03-01";
  const now = new Date("2028-03-01T15:30:00Z");
  const [task] = await db.insert(tasks).values({ userId, title: "Test", plannedDate: date, startTime: "23:15", durationMinutes: 30, travelMinutes: 30, remindMinutes: 15 }).returning();
  const message = { userId, kind: "task" as const, id: task.id, date, at: now.toISOString() };
  await db.insert(userSettings).values({ userId, locale: "vi" });
  // The previous release writes only its known settings columns.
  await db.insert(userSettings).values({ userId, enabled: true, reviewTime: "22:30" })
    .onConflictDoUpdate({ target: userSettings.userId, set: { enabled: true, reviewTime: "22:30" } });
  const titles: string[] = [];
  const transport = async (_device: unknown, payload: { title: string }) => { titles.push(payload.title); return 201; };
  assert.equal(await deliverReminder(message, () => now, transport), 200);
  assert.match(titles[0], /^Đi lúc /);
  await db.update(userSettings).set({ locale: "en" }).where(eq(userSettings.userId, userId));
  const next = new Date(+now + 86400000);
  await db.update(tasks).set({ plannedDate: "2028-03-02" }).where(eq(tasks.id, task.id));
  assert.equal(await deliverReminder({ ...message, date: "2028-03-02", at: next.toISOString() }, () => next, transport), 200);
  assert.match(titles[1], /^Leave at /);
});

test("course tasks are neither planned nor delivered, even with an old lead time", async t => {
  const userId = crypto.randomUUID();
  t.after(() => db.delete(user).where(eq(user.id, userId)));
  await db.insert(user).values({ id: userId, name: "Test", email: userId + "@example.test" });
  await db.insert(pushSubscriptions).values({ userId, endpoint: crypto.randomUUID(), auth: "a", p256dh: "p" });
  const [course, project] = await db.insert(projects).values([
    { userId, name: "Course", course: true, position: 0 }, { userId, name: "Project", position: 1 },
  ]).returning();
  const date = "2028-03-01", at = "2028-03-01T01:45:00.000Z";
  const base = { userId, plannedDate: date, startTime: "09:00", durationMinutes: 30, remindMinutes: 15 };
  const [lesson, extra, detached, regular] = await db.insert(tasks).values([
    { ...base, title: "Lesson", projectId: course.id, videoSeconds: 1800 },
    { ...base, title: "Exercise", projectId: course.id },
    { ...base, title: "Detached lesson", videoSeconds: 1800 },
    { ...base, title: "Regular", projectId: project.id },
  ]).returning();
  const planned: string[] = [];
  await scheduleUser(userId, new Date("2028-03-01T00:00:00Z"), undefined, async message => {
    if (message.kind === "task") planned.push(message.id);
  });
  assert.deepEqual(planned, [regular.id]);
  let sent = 0;
  const send = (id: string) => deliverReminder({ kind: "task", id, date, at, userId }, () => new Date(at), async () => { sent++; return 201; });
  for (const task of [lesson, extra, detached]) assert.equal(await send(task.id), 200);
  assert.equal(sent, 0);
  assert.equal(await send(regular.id), 200);
  assert.equal(sent, 1);
});
