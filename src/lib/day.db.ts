import assert from "node:assert/strict";
import { after, test } from "node:test";
import { eq } from "drizzle-orm";
import { eventCancellations, events, tasks, user } from "../db/schema.ts";
import { vietnamInstant } from "./schedule.ts";
import { ACTION_ERROR } from "./tasks.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw Error("TEST_DATABASE_URL is required");
const parsed = new URL(url);
if (
  !["postgres:", "postgresql:"].includes(parsed.protocol) ||
  !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) ||
  parsed.search ||
  parsed.hash
) {
  throw Error("TEST_DATABASE_URL must be local without query parameters");
}
process.env.DATABASE_URL = parsed.href;

const { db } = await import("../db/index.ts");
const { createActions, getDay, getMonthCounts } = await import("./day.ts");

function formData(entries: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

function pgCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let i = 0; i < 6 && current && typeof current === "object"; i++) {
    const rec = current as { code?: unknown; cause?: unknown };
    if (typeof rec.code === "string") return rec.code;
    current = rec.cause;
  }
  return undefined;
}

async function assertPgCode(promise: Promise<unknown>, expected: string) {
  await assert.rejects(promise, (error) => pgCode(error) === expected);
}

after(async () => {
  await db.$client.end();
});

test("database check constraints, actions, day view, month counts, soft delete/restore/purge, and isolation", async (t) => {
  const userA = `u-a-${crypto.randomUUID()}`;
  const userB = `u-b-${crypto.randomUUID()}`;
  await db.insert(user).values([
    { id: userA, name: "User A", email: `${userA}@example.test` },
    { id: userB, name: "User B", email: `${userB}@example.test` },
  ]);
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userA));
    await db.delete(user).where(eq(user.id, userB));
  });

  // Fixed Vietnam time: 2026-12-25 08:00 (+07:00) = 2026-12-25T01:00:00Z
  let currentNow = vietnamInstant("2026-12-25", 8 * 60);
  let activeUser: { id: string } | undefined = { id: userA };
  let revalidations = 0;
  const actions = createActions({
    getUser: async () => activeUser,
    revalidate: () => {
      revalidations++;
    },
    now: () => currentNow,
  });

  // 1. Database constraints reject invalid combinations directly.
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", startTime: "09:00", durationMinutes: 30 }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", plannedDate: "2026-12-25", startTime: "09:00" }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", durationMinutes: 0 }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", durationMinutes: 1441 }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", travelMinutes: -1 }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", travelMinutes: 721 }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", remindMinutes: -1 }),
    "23514",
  );
  await assertPgCode(
    db.insert(tasks).values({ userId: userA, title: "Bad", remindMinutes: 1441 }),
    "23514",
  );

  for (const badEvent of [
    { title: "   " },
    { title: "a".repeat(501) },
    { location: "a".repeat(501) },
    { durationMinutes: 0 },
    { durationMinutes: 1441 },
    { travelMinutes: -1 },
    { travelMinutes: 721 },
    { remindMinutes: -1 },
    { remindMinutes: 1441 },
    { repeatsWeekly: false, repeatUntil: "2027-01-01" },
    { repeatsWeekly: true, repeatUntil: "2026-12-24" },
  ]) {
    await assertPgCode(
      db.insert(events).values({
        userId: userA,
        title: "Valid",
        date: "2026-12-25",
        startTime: "09:00",
        ...badEvent,
      }),
      "23514",
    );
  }

  // Unique (event_id, date) on event_cancellations.
  const [chkEvent] = await db.insert(events).values({
    userId: userA,
    title: "Repeat check",
    date: "2026-12-25",
    startTime: "09:00",
    repeatsWeekly: true,
  }).returning();
  await db.insert(eventCancellations).values({ eventId: chkEvent.id, date: "2026-12-25" });
  await assertPgCode(
    db.insert(eventCancellations).values({ eventId: chkEvent.id, date: "2026-12-25" }),
    "23505",
  );
  await db.delete(events).where(eq(events.id, chkEvent.id));

  // 2. Unauthenticated rejection across actions.
  activeUser = undefined;
  assert.equal((await actions.addTask(formData({ title: "X" }))).ok, false);
  const unauthMonth = await actions.loadMonth("2026-12");
  assert.equal(unauthMonth.ok, false);
  if (!unauthMonth.ok) assert.equal(unauthMonth.code, "unauthenticated");

  // 3. Task actions, absent vs empty, planned after due, invalid combinations.
  activeUser = { id: userA };
  assert.equal((await actions.addTask(formData({
    title: "Bad timed",
    plannedDate: "2026-12-25",
    startTime: "09:00",
  }))).ok, false);
  assert.equal((await actions.addTask(formData({
    title: "Timed today",
    plannedDate: "2026-12-25",
    dueDate: "2026-12-20", // planned after due is allowed and not overdue
    startTime: "09:00",
    durationMinutes: "60",
    travelMinutes: "30",
  }))).ok, true);
  assert.equal((await actions.addTask(formData({
    title: "Untimed with duration",
    plannedDate: "2026-12-25",
    durationMinutes: "45",
  }))).ok, true);
  assert.equal((await actions.addTask(formData({
    title: "Due only past",
    dueDate: "2026-12-22",
    durationMinutes: "30",
  }))).ok, true);
  assert.equal((await actions.addTask(formData({
    title: "Due only today",
    dueDate: "2026-12-25",
    durationMinutes: "30",
  }))).ok, true);
  assert.equal((await actions.addTask(formData({
    title: "Due only future",
    dueDate: "2026-12-27",
    durationMinutes: "30",
  }))).ok, true);

  // Legacy 4-field updateTask keeps omitted timed fields unchanged.
  const rowsA = await db.select().from(tasks).where(eq(tasks.userId, userA));
  const timedToday = rowsA.find((r) => r.title === "Timed today")!;
  assert.equal(timedToday.remindMinutes, 15);
  assert.deepEqual(
    await actions.updateTask(timedToday.id, formData({
      title: "Timed today renamed",
      notes: "Note",
      plannedDate: "2026-12-25",
      dueDate: "2026-12-20",
    })),
    { ok: true },
  );
  const [afterLegacy] = await db.select().from(tasks).where(eq(tasks.id, timedToday.id));
  assert.equal(afterLegacy.startTime, "09:00:00");
  assert.equal(afterLegacy.durationMinutes, 60);
  assert.equal(afterLegacy.travelMinutes, 30);
  assert.equal(afterLegacy.remindMinutes, 15);

  // Clearing plannedDate without startTime auto-clears startTime; explicit contradiction fails.
  const badClear = await actions.updateTask(timedToday.id, formData({ plannedDate: "", startTime: "09:00" }));
  assert.equal(badClear.ok, false);
  if (!badClear.ok) assert.equal(badClear.code, "invalid");
  assert.deepEqual(await actions.updateTask(timedToday.id, formData({ plannedDate: "" })), { ok: true });
  const [afterClear] = await db.select().from(tasks).where(eq(tasks.id, timedToday.id));
  assert.equal(afterClear.plannedDate, null);
  assert.equal(afterClear.startTime, null);
  assert.equal(afterClear.durationMinutes, 60);

  // Restore timing via partial update + clear remindMinutes explicitly.
  assert.deepEqual(
    await actions.updateTask(timedToday.id, formData({
      plannedDate: "2026-12-25",
      startTime: "09:00",
      remindMinutes: "",
    })),
    { ok: true },
  );
  const [restoredTiming] = await db.select().from(tasks).where(eq(tasks.id, timedToday.id));
  assert.equal(restoredTiming.remindMinutes, null);

  // Cross-midnight neighbouring items for 2026-12-25.
  assert.deepEqual(await actions.addEvent(formData({
    title: "Prev midnight event",
    date: "2026-12-24",
    startTime: "23:30",
    durationMinutes: "60",
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "Early event",
    date: "2026-12-25",
    startTime: "00:15",
    durationMinutes: "30",
    travelMinutes: "30",
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "Late event",
    date: "2026-12-25",
    startTime: "23:30",
    durationMinutes: "30",
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "Next travel event",
    date: "2026-12-26",
    startTime: "00:15",
    durationMinutes: "30",
    travelMinutes: "30",
  })), { ok: true });

  // Weekly event across year end, with one cancelled date.
  assert.deepEqual(await actions.addEvent(formData({
    title: "Weekly standup",
    date: "2026-12-29",
    startTime: "10:00",
    durationMinutes: "30",
    repeatsWeekly: "true",
    repeatUntil: "2027-01-12",
  })), { ok: true });
  const eventsA = await db.select().from(events).where(eq(events.userId, userA));
  const weekly = eventsA.find((e) => e.title === "Weekly standup")!;
  assert.equal((await actions.cancelOccurrence(weekly.id, "2026-12-30")).ok, false); // wrong weekday
  assert.equal((await actions.cancelOccurrence(weekly.id, "2027-01-19")).ok, false); // past repeatUntil
  assert.deepEqual(await actions.cancelOccurrence(weekly.id, "2027-01-05"), { ok: true });
  assert.deepEqual(await actions.cancelOccurrence(weekly.id, "2027-01-05"), { ok: true }); // idempotent
  const earlyEvent = eventsA.find((e) => e.title === "Early event")!;
  assert.equal((await actions.cancelOccurrence(earlyEvent.id, "2026-12-25")).ok, false); // non-repeating

  // 4. Verify getDay for today, past, and future.
  const todayView = await getDay(userA, "2026-12-25", currentNow);
  assert.equal(todayView.date, "2026-12-25");
  assert.equal(todayView.today, "2026-12-25");
  assert.deepEqual(todayView.timed.map((i) => i.title), ["Early event", "Timed today renamed", "Late event"]);
  assert.equal(todayView.timed[0].leavesPreviousDay, true);
  assert.deepEqual(todayView.timed[0].overlaps.map((o) => o.title), ["Prev midnight event"]);
  assert.deepEqual(todayView.timed[2].overlaps.map((o) => o.title), ["Next travel event"]);
  // Totals exclude untimed task duration (45m) and neighbouring events.
  assert.deepEqual(todayView.totals, { durationMinutes: 120, travelMinutes: 60 });
  assert.deepEqual(todayView.untimed.map((x) => x.title).sort(), ["Due only today", "Untimed with duration"]);
  assert.deepEqual(todayView.overdue.map((x) => x.title), ["Due only past"]);
  // Next at 08:00 is "Timed today renamed" (leave 08:30).
  assert.equal(todayView.next?.id, timedToday.id);
  assert.equal(todayView.next?.until, "leave");
  // Next at 08:40 (after leave time) switches to start.
  const afterLeave = await getDay(userA, "2026-12-25", vietnamInstant("2026-12-25", 8 * 60 + 40));
  assert.equal(afterLeave.next?.until, "start");

  // Past and future day views.
  const futureView = await getDay(userA, "2026-12-27", currentNow);
  assert.deepEqual(futureView.overdue, []);
  assert.equal(futureView.next, null);
  assert.deepEqual(futureView.untimed.map((x) => x.title), ["Due only future"]);

  // 5. Completed tasks & reopening older tasks (Amendment 1 #1 and #2).
  // Timed task planned 2026-12-20 and completed 2026-12-20 stays in timed on 2026-12-20.
  assert.deepEqual(await actions.addTask(formData({
    title: "Same day done timed",
    plannedDate: "2026-12-20",
    startTime: "10:00",
    durationMinutes: "60",
  })), { ok: true });
  // Timed task planned 2026-12-19 and completed 2026-12-20 is done on both days.
  assert.deepEqual(await actions.addTask(formData({
    title: "Cross day done timed",
    plannedDate: "2026-12-19",
    startTime: "10:00",
    durationMinutes: "30",
  })), { ok: true });
  // Untimed task planned 2026-12-20 and completed 2026-12-20.
  assert.deepEqual(await actions.addTask(formData({
    title: "Old untimed done",
    plannedDate: "2026-12-20",
    durationMinutes: "30",
  })), { ok: true });
  // Overlapping open event on 2026-12-20 to prove done timed task never triggers overlaps.
  assert.deepEqual(await actions.addEvent(formData({
    title: "Open event Dec 20",
    date: "2026-12-20",
    startTime: "10:15",
    durationMinutes: "30",
  })), { ok: true });

  const allA = await db.select().from(tasks).where(eq(tasks.userId, userA));
  const sameDayTimed = allA.find((r) => r.title === "Same day done timed")!;
  const crossDayTimed = allA.find((r) => r.title === "Cross day done timed")!;
  const oldUntimed = allA.find((r) => r.title === "Old untimed done")!;

  currentNow = vietnamInstant("2026-12-20", 12 * 60);
  await actions.setTaskDone(sameDayTimed.id, true);
  await actions.setTaskDone(crossDayTimed.id, true);
  await actions.setTaskDone(oldUntimed.id, true);

  currentNow = vietnamInstant("2026-12-25", 8 * 60);
  const dec19 = await getDay(userA, "2026-12-19", currentNow);
  assert.deepEqual(dec19.timed.map((i) => [i.title, i.done]), [["Cross day done timed", true]]);
  assert.deepEqual(dec19.completed, []);

  const dec20 = await getDay(userA, "2026-12-20", currentNow);
  assert.deepEqual(dec20.timed.map((i) => [i.title, i.done]), [
    ["Same day done timed", true],
    ["Open event Dec 20", false],
  ]);
  assert.deepEqual(dec20.timed[0].overlaps, []);
  assert.deepEqual(dec20.timed[1].overlaps, []);
  assert.deepEqual(dec20.totals, { durationMinutes: 90, travelMinutes: 0 });
  assert.deepEqual(dec20.completed.map((x) => x.title).sort(), ["Cross day done timed", "Old untimed done"]);
  assert.deepEqual(dec20.overdue, []);
  assert.equal(dec20.next, null);

  // Reopen the older tasks: they return to their past planned day AND today's overdue.
  await actions.setTaskDone(sameDayTimed.id, false);
  await actions.setTaskDone(oldUntimed.id, false);
  const dec20Reopened = await getDay(userA, "2026-12-20", currentNow);
  assert.equal(dec20Reopened.timed[0].done, false);
  assert.deepEqual(dec20Reopened.timed[0].overlaps.map((o) => o.title), ["Open event Dec 20"]);
  assert.deepEqual(dec20Reopened.untimed.map((x) => x.title), ["Old untimed done"]);
  assert.deepEqual(dec20Reopened.completed.map((x) => x.title), ["Cross day done timed"]);
  const todayAfterReopen = await getDay(userA, "2026-12-25", currentNow);
  assert.deepEqual(todayAfterReopen.overdue.map((x) => x.title).sort(), [
    "Due only past",
    "Old untimed done",
    "Same day done timed",
  ]);

  // 6. getMonthCounts & loadMonth (42-day grid, excludes due-only, cancelled, completed, deleted).
  const loadedMonth = await actions.loadMonth("2026-12");
  assert.equal(loadedMonth.ok, true);
  if (loadedMonth.ok) {
    assert.equal(Object.keys(loadedMonth.data).length, 42);
    assert.equal(loadedMonth.data["2026-11-30"], 0);
    assert.equal(loadedMonth.data["2027-01-10"], 0);
    // 2026-12-25: Timed today renamed + Untimed with duration + Early event + Late event (Due only today excluded!).
    assert.equal(loadedMonth.data["2026-12-25"], 4);
    assert.equal(loadedMonth.data["2026-12-27"], 0); // Due only future excluded.
    assert.equal(loadedMonth.data["2026-12-29"], 1); // Weekly standup.
    assert.equal(loadedMonth.data["2027-01-05"], 0); // Cancelled occurrence.
  }
  assert.equal((await actions.loadMonth("2026-13")).ok, false);

  // Restore cancelled occurrence and verify count updates.
  assert.deepEqual(await actions.restoreOccurrence(weekly.id, "2027-01-05"), { ok: true });
  const nonCancelledRestore = await actions.restoreOccurrence(weekly.id, "2027-01-05");
  assert.equal(nonCancelledRestore.ok, false);
  if (!nonCancelledRestore.ok) assert.equal(nonCancelledRestore.code, "not_found");
  assert.equal((await getMonthCounts(userA, "2026-12"))["2027-01-05"], 1);

  // 7. Two-user isolation for every action and query.
  const [taskB] = await db.insert(tasks).values({
    userId: userB,
    title: "B secret task",
    plannedDate: "2026-12-25",
  }).returning();
  const [eventB] = await db.insert(events).values({
    userId: userB,
    title: "B secret event",
    date: "2026-12-25",
    startTime: "15:00",
    repeatsWeekly: true,
  }).returning();

  activeUser = { id: userB };
  for (const res of [
    await actions.updateTask(timedToday.id, formData({ title: "Hijack" })),
    await actions.deleteTask(timedToday.id),
    await actions.restoreTask(timedToday.id),
    await actions.setTaskDone(timedToday.id, true),
    await actions.planToday(oldUntimed.id),
    await actions.updateEvent(weekly.id, formData({ title: "Hijack" })),
    await actions.deleteEvent(weekly.id),
    await actions.restoreEvent(weekly.id),
    await actions.cancelOccurrence(weekly.id, "2026-12-29"),
    await actions.restoreOccurrence(weekly.id, "2026-12-29"),
  ]) {
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "not_found");
  }
  const dayB = await getDay(userB, "2026-12-25", currentNow);
  assert.deepEqual(dayB.untimed.map((x) => x.id), [taskB.id]);
  assert.deepEqual(dayB.timed.map((x) => x.id), [eventB.id]);
  assert.equal((await getMonthCounts(userB, "2026-12"))["2026-12-25"], 2);
  assert.equal((await getMonthCounts(userB, "2026-12"))["2026-12-29"], 0);
  assert.equal((await getMonthCounts(userB, "2026-12"))["2027-01-01"], 1);

  // User A planToday on own task works.
  activeUser = { id: userA };
  assert.deepEqual(await actions.planToday(oldUntimed.id), { ok: true });
  const [plannedA] = await db.select().from(tasks).where(eq(tasks.id, oldUntimed.id));
  assert.equal(plannedA.plannedDate, "2026-12-25");

  // 8. Soft delete, restore, and purge (>24h only for the acting user).
  assert.deepEqual(await actions.deleteTask(oldUntimed.id), { ok: true });
  assert.equal((await getDay(userA, "2026-12-25", currentNow)).untimed.some((x) => x.id === oldUntimed.id), false);
  assert.equal((await actions.updateTask(oldUntimed.id, formData({ title: "Edit deleted" }))).ok, false);
  assert.equal((await actions.setTaskDone(oldUntimed.id, true)).ok, false);
  assert.equal((await actions.planToday(oldUntimed.id)).ok, false);
  activeUser = { id: userB };
  assert.equal((await actions.deleteTask(oldUntimed.id)).ok, false);
  activeUser = { id: userA };
  assert.deepEqual(await actions.deleteTask(oldUntimed.id), { ok: true });
  assert.deepEqual(await actions.restoreTask(oldUntimed.id), { ok: true });
  assert.equal((await getDay(userA, "2026-12-25", currentNow)).untimed.some((x) => x.id === oldUntimed.id), true);

  // Soft delete event hides occurrences and keeps cancellations intact across restore.
  assert.deepEqual(await actions.cancelOccurrence(weekly.id, "2027-01-05"), { ok: true });
  assert.deepEqual(await actions.deleteEvent(weekly.id), { ok: true });
  activeUser = { id: userB };
  assert.equal((await actions.deleteEvent(weekly.id)).ok, false);
  activeUser = { id: userA };
  assert.deepEqual(await actions.deleteEvent(weekly.id), { ok: true });
  assert.equal((await getMonthCounts(userA, "2026-12"))["2026-12-29"], 0);
  assert.equal((await actions.updateEvent(weekly.id, formData({ title: "Edit deleted" }))).ok, false);
  assert.equal((await actions.cancelOccurrence(weekly.id, "2026-12-29")).ok, false);
  assert.equal((await actions.restoreOccurrence(weekly.id, "2027-01-05")).ok, false);
  assert.deepEqual(await actions.restoreEvent(weekly.id), { ok: true });
  assert.equal((await getMonthCounts(userA, "2026-12"))["2026-12-29"], 1);
  assert.equal((await getMonthCounts(userA, "2026-12"))["2027-01-05"], 0);

  // updateEvent turning repeatsWeekly off clears repeatUntil.
  assert.deepEqual(await actions.updateEvent(weekly.id, formData({ repeatsWeekly: "" })), { ok: true });
  const [updatedWeekly] = await db.select().from(events).where(eq(events.id, weekly.id));
  assert.equal(updatedWeekly.repeatsWeekly, false);
  assert.equal(updatedWeekly.repeatUntil, null);

  // Purge test: backdate deletedAt for A (>24h and <24h) and B (>24h).
  const olderThanDay = new Date(currentNow.getTime() - 25 * 60 * 60 * 1000);
  const youngerThanDay = new Date(currentNow.getTime() - 23 * 60 * 60 * 1000);
  const [oldTaskA] = await db.insert(tasks).values({ userId: userA, title: "Old del A", deletedAt: olderThanDay }).returning();
  const [freshTaskA] = await db.insert(tasks).values({ userId: userA, title: "Fresh del A", deletedAt: youngerThanDay }).returning();
  const [oldEventA] = await db.insert(events).values({
    userId: userA,
    title: "Old ev A",
    date: "2026-12-25",
    startTime: "12:00",
    repeatsWeekly: true,
    deletedAt: olderThanDay,
  }).returning();
  await db.insert(eventCancellations).values({ eventId: oldEventA.id, date: "2026-12-25" });
  const [oldTaskB] = await db.insert(tasks).values({ userId: userB, title: "Old del B", deletedAt: olderThanDay }).returning();
  const [oldEventB] = await db.insert(events).values({
    userId: userB,
    title: "Old ev B",
    date: "2026-12-25",
    startTime: "12:00",
    deletedAt: olderThanDay,
  }).returning();

  // Trigger purge via A's deleteTask.
  assert.deepEqual(await actions.deleteTask(oldUntimed.id), { ok: true });
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, oldTaskA.id))).length, 0);
  assert.equal((await db.select().from(events).where(eq(events.id, oldEventA.id))).length, 0);
  assert.equal((await db.select().from(eventCancellations).where(eq(eventCancellations.eventId, oldEventA.id))).length, 0);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, freshTaskA.id))).length, 1);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, oldTaskB.id))).length, 1);
  assert.equal((await db.select().from(events).where(eq(events.id, oldEventB.id))).length, 1);

  // Trigger purge via A's deleteEvent too.
  const [oldTaskA2] = await db.insert(tasks).values({ userId: userA, title: "Old del A2", deletedAt: olderThanDay }).returning();
  assert.deepEqual(await actions.deleteEvent(weekly.id), { ok: true });
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, oldTaskA2.id))).length, 0);
  assert.equal((await db.select().from(tasks).where(eq(tasks.id, oldTaskB.id))).length, 1);

  assert.ok(revalidations > 0);
});

test("idempotent addTask and addEvent handle retries, concurrency, soft-deleted ids, and other users' ids (Amendment 4)", async (t) => {
  const userA = `u-a-${crypto.randomUUID()}`;
  const userB = `u-b-${crypto.randomUUID()}`;
  await db.insert(user).values([
    { id: userA, name: "User A", email: `${userA}@example.test` },
    { id: userB, name: "User B", email: `${userB}@example.test` },
  ]);
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userA));
    await db.delete(user).where(eq(user.id, userB));
  });

  let activeUser: { id: string } = { id: userA };
  const actions = createActions({
    getUser: async () => activeUser,
    revalidate: () => {},
    now: () => vietnamInstant("2026-12-25", 8 * 60),
  });

  // Sequential and concurrent duplicate addTask with client id.
  const taskId = crypto.randomUUID();
  const [firstTaskRes, secondTaskRes] = await Promise.all([
    actions.addTask(formData({ id: taskId, title: "Concurrent task", durationMinutes: "30" })),
    actions.addTask(formData({ id: taskId, title: "Concurrent task", durationMinutes: "30" })),
  ]);
  assert.deepEqual(firstTaskRes, { ok: true });
  assert.deepEqual(secondTaskRes, { ok: true });
  assert.deepEqual(await actions.addTask(formData({ id: taskId, title: "Retry changed title", durationMinutes: "30" })), { ok: true });
  const taskRows = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.equal(taskRows.length, 1);
  assert.equal(taskRows[0].title, "Concurrent task");

  // Same user's soft-deleted task id returns ok without restoring or changing it.
  assert.deepEqual(await actions.deleteTask(taskId), { ok: true });
  assert.deepEqual(await actions.addTask(formData({ id: taskId, title: "After delete", durationMinutes: "30" })), { ok: true });
  const [deletedTask] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.ok(deletedTask.deletedAt !== null);
  assert.equal(deletedTask.title, "Concurrent task");

  // Another user's task id (soft-deleted and active) returns generic save error and leaves row intact.
  const activeTaskIdA = crypto.randomUUID();
  assert.deepEqual(await actions.addTask(formData({ id: activeTaskIdA, title: "A active task", durationMinutes: "30" })), { ok: true });
  activeUser = { id: userB };
  for (const id of [activeTaskIdA, taskId]) {
    const res = await actions.addTask(formData({ id, title: "B collision", durationMinutes: "30" }));
    assert.deepEqual(res, { ok: false, code: "error", error: ACTION_ERROR.save });
  }
  const [untouchedTaskA] = await db.select().from(tasks).where(eq(tasks.id, activeTaskIdA));
  assert.equal(untouchedTaskA.userId, userA);
  assert.equal(untouchedTaskA.title, "A active task");

  // Without id, identical adds still insert separate rows.
  assert.deepEqual(await actions.addTask(formData({ title: "No id dup", durationMinutes: "30" })), { ok: true });
  assert.deepEqual(await actions.addTask(formData({ title: "No id dup", durationMinutes: "30" })), { ok: true });
  assert.equal((await db.select().from(tasks).where(eq(tasks.userId, userB))).length, 2);

  // Sequential and concurrent duplicate addEvent with client id.
  activeUser = { id: userA };
  const eventId = crypto.randomUUID();
  const [firstEventRes, secondEventRes] = await Promise.all([
    actions.addEvent(formData({ id: eventId, title: "Concurrent event", date: "2026-12-25", startTime: "09:00" })),
    actions.addEvent(formData({ id: eventId, title: "Concurrent event", date: "2026-12-25", startTime: "09:00" })),
  ]);
  assert.deepEqual(firstEventRes, { ok: true });
  assert.deepEqual(secondEventRes, { ok: true });
  assert.deepEqual(
    await actions.addEvent(formData({ id: eventId, title: "Retry changed", date: "2026-12-26", startTime: "11:00" })),
    { ok: true },
  );
  const eventRows = await db.select().from(events).where(eq(events.id, eventId));
  assert.equal(eventRows.length, 1);
  assert.equal(eventRows[0].title, "Concurrent event");
  assert.equal(eventRows[0].date, "2026-12-25");

  // Same user's soft-deleted event id returns ok without restoring or changing it.
  assert.deepEqual(await actions.deleteEvent(eventId), { ok: true });
  assert.deepEqual(
    await actions.addEvent(formData({ id: eventId, title: "After delete", date: "2026-12-26", startTime: "12:00" })),
    { ok: true },
  );
  const [deletedEvent] = await db.select().from(events).where(eq(events.id, eventId));
  assert.ok(deletedEvent.deletedAt !== null);
  assert.equal(deletedEvent.title, "Concurrent event");

  // Another user's event id (active and soft-deleted) returns generic save error and leaves row intact.
  const activeEventIdA = crypto.randomUUID();
  assert.deepEqual(
    await actions.addEvent(formData({ id: activeEventIdA, title: "A active event", date: "2026-12-25", startTime: "10:00" })),
    { ok: true },
  );
  activeUser = { id: userB };
  for (const id of [activeEventIdA, eventId]) {
    const res = await actions.addEvent(formData({ id, title: "B collision", date: "2026-12-25", startTime: "10:00" }));
    assert.deepEqual(res, { ok: false, code: "error", error: ACTION_ERROR.save });
  }
  const [untouchedEventA] = await db.select().from(events).where(eq(events.id, activeEventIdA));
  assert.equal(untouchedEventA.userId, userA);
  assert.equal(untouchedEventA.title, "A active event");
});

test("setTaskDone keeps the first completion time across repeated completes and updates after reopen (Amendment 4)", async (t) => {
  const userId = `u-done-${crypto.randomUUID()}`;
  await db.insert(user).values({ id: userId, name: "Done User", email: `${userId}@example.test` });
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId));
  });

  const day1Done = vietnamInstant("2026-12-20", 10 * 60);
  const day2Done = vietnamInstant("2026-12-21", 15 * 60);
  const day3Done = vietnamInstant("2026-12-22", 9 * 60);
  let currentNow = day1Done;
  const actions = createActions({
    getUser: async () => ({ id: userId }),
    revalidate: () => {},
    now: () => currentNow,
  });

  const taskId = crypto.randomUUID();
  assert.deepEqual(await actions.addTask(formData({ id: taskId, title: "Complete twice", durationMinutes: "30" })), { ok: true });
  assert.deepEqual(await actions.setTaskDone(taskId, true), { ok: true });

  currentNow = day2Done;
  assert.deepEqual(await actions.setTaskDone(taskId, true), { ok: true });
  const [afterSecond] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.equal(afterSecond.completedAt?.toISOString(), day1Done.toISOString());
  assert.deepEqual((await getDay(userId, "2026-12-20", day2Done)).completed.map((r) => r.id), [taskId]);
  assert.deepEqual((await getDay(userId, "2026-12-21", day2Done)).completed, []);

  assert.deepEqual(await actions.setTaskDone(taskId, false), { ok: true });
  const [reopened] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.equal(reopened.completedAt, null);
  assert.deepEqual((await getDay(userId, "2026-12-20", day2Done)).completed, []);

  currentNow = day3Done;
  assert.deepEqual(await actions.setTaskDone(taskId, true), { ok: true });
  const [recompleted] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.equal(recompleted.completedAt?.toISOString(), day3Done.toISOString());
  assert.deepEqual((await getDay(userId, "2026-12-22", day3Done)).completed.map((r) => r.id), [taskId]);
});

test("concurrent partial edits of different fields preserve both edits", async (t) => {
  const userId = `u-conc-${crypto.randomUUID()}`;
  await db.insert(user).values({ id: userId, name: "Conc User", email: `${userId}@example.test` });
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId));
  });

  const actions = createActions({
    getUser: async () => ({ id: userId }),
    revalidate: () => {},
    now: () => vietnamInstant("2026-12-25", 8 * 60),
  });

  const taskId = crypto.randomUUID();
  assert.deepEqual(await actions.addTask(formData({ id: taskId, title: "Initial task", notes: "Initial note", durationMinutes: "30" })), { ok: true });
  const [taskA, taskB] = await Promise.all([
    actions.updateTask(taskId, formData({ title: "Updated title" })),
    actions.updateTask(taskId, formData({ notes: "Updated notes", dueDate: "2026-12-30" })),
  ]);
  assert.deepEqual(taskA, { ok: true });
  assert.deepEqual(taskB, { ok: true });
  const [mergedTask] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.equal(mergedTask.title, "Updated title");
  assert.equal(mergedTask.notes, "Updated notes");
  assert.equal(mergedTask.dueDate, "2026-12-30");

  const eventId = crypto.randomUUID();
  assert.deepEqual(
    await actions.addEvent(formData({ id: eventId, title: "Initial event", location: "Room A", date: "2026-12-25", startTime: "09:00" })),
    { ok: true },
  );
  const [eventA, eventB] = await Promise.all([
    actions.updateEvent(eventId, formData({ title: "Updated event" })),
    actions.updateEvent(eventId, formData({ location: "Room B" })),
  ]);
  assert.deepEqual(eventA, { ok: true });
  assert.deepEqual(eventB, { ok: true });
  const [mergedEvent] = await db.select().from(events).where(eq(events.id, eventId));
  assert.equal(mergedEvent.title, "Updated event");
  assert.equal(mergedEvent.location, "Room B");
});

test("12-hour travel and 24-hour duration across midnight resolve accurately under TZ=UTC", async (t) => {
  const userId = `u-max-${crypto.randomUUID()}`;
  await db.insert(user).values({ id: userId, name: "Max User", email: `${userId}@example.test` });
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId));
  });

  const actions = createActions({
    getUser: async () => ({ id: userId }),
    revalidate: () => {},
    now: () => new Date("2026-12-24T17:00:00.000Z"), // 2026-12-25 00:00+07:00
  });

  assert.deepEqual(await actions.addEvent(formData({
    title: "D-2 long",
    date: "2026-12-23",
    startTime: "23:00",
    durationMinutes: "1440", // ends 2026-12-24 23:00
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "Target max",
    date: "2026-12-25",
    startTime: "00:30",
    travelMinutes: "720", // leaves 2026-12-24 12:30
    durationMinutes: "1440", // ends 2026-12-26 00:30
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "Target late",
    date: "2026-12-25",
    startTime: "23:30",
    durationMinutes: "1440", // ends 2026-12-26 23:30
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "D+1 early",
    date: "2026-12-26",
    startTime: "00:00",
    durationMinutes: "60", // 2026-12-26 00:00..01:00
  })), { ok: true });
  assert.deepEqual(await actions.addEvent(formData({
    title: "D+2 travel",
    date: "2026-12-27",
    startTime: "01:00",
    travelMinutes: "720", // leaves 2026-12-26 13:00
    durationMinutes: "60",
  })), { ok: true });

  const day = await getDay(userId, "2026-12-25", new Date("2026-12-24T17:00:00.000Z"));
  assert.equal(day.date, "2026-12-25");
  assert.equal(day.today, "2026-12-25");
  assert.deepEqual(day.totals, { durationMinutes: 2880, travelMinutes: 720 });

  const [targetMax, targetLate] = day.timed;
  assert.equal(targetMax.title, "Target max");
  assert.equal(targetMax.leaveTime, "12:30");
  assert.equal(targetMax.leavesPreviousDay, true);
  assert.equal(targetMax.endTime, "00:30");
  assert.equal(targetMax.endsNextDay, true);
  assert.deepEqual(
    targetMax.overlaps.map((o) => [o.title, o.start, o.end, o.minutes]),
    [
      ["D-2 long", "12:30", "23:00", 630],
      ["Target late", "23:30", "00:30", 60],
      ["D+1 early", "00:00", "00:30", 30],
    ],
  );
  assert.equal(targetLate.title, "Target late");
  assert.deepEqual(
    targetLate.overlaps.map((o) => [o.title, o.start, o.end, o.minutes]),
    [
      ["Target max", "23:30", "00:30", 60],
      ["D+1 early", "00:00", "01:00", 60],
      ["D+2 travel", "13:00", "23:30", 630],
    ],
  );
  assert.deepEqual(day.next, {
    kind: "event",
    id: targetMax.id,
    title: "Target max",
    startTime: "00:30",
    leaveTime: "12:30",
    travelMinutes: 720,
    until: "start",
    at: "2026-12-24T17:30:00.000Z",
  });
});

test("appointment completion is owner-scoped and isolated by occurrence in Day and Calendar", async t => {
  const { getRange } = await import("./calendar.ts");
  const { dayTabContents } = await import("./day-tabs.ts");
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name: id, email: id + "@example.test" });
  t.after(async () => { await db.delete(user).where(eq(user.id, id)); });
  const date = "2026-12-30";
  const [event] = await db.insert(events).values({
    userId: id, title: "Appointment", date, startTime: "14:30", repeatsWeekly: true, remindMinutes: null,
  }).returning();
  const actions = createActions({ getUser: async () => ({ id }), revalidate() {} });
  const other = createActions({ getUser: async () => ({ id: crypto.randomUUID() }), revalidate() {} });
  assert.equal((await other.setEventDone(event.id, date, true)).ok, false);
  assert.equal((await actions.setEventDone(event.id, "2026-12-31", true)).ok, false);
  assert.ok((await actions.setEventDone(event.id, date, true)).ok);
  assert.ok((await actions.setEventDone(event.id, date, true)).ok);
  const contents = dayTabContents(await getDay(id, date));
  assert.equal(contents.schedule.length, 0);
  assert.equal((await getMonthCounts(id, "2026-12"))[date], 0);
  assert.equal(contents.doneEvents[0].id, event.id);
  assert.equal(contents.counts.done, 1);
  assert.deepEqual((await getRange(id, date, "2027-01-06")).map(i => i.done), [true, false]);
  assert.ok((await actions.setEventDone(event.id, date, false)).ok);
  assert.equal(dayTabContents(await getDay(id, date)).schedule.length, 1);
  await actions.cancelOccurrence(event.id, date);
  assert.equal((await actions.setEventDone(event.id, date, true)).ok, false);
});
