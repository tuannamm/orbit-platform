import assert from "node:assert/strict";
import { after, test } from "node:test";
import { eq } from "drizzle-orm";
import { events, tasks, user, type Task } from "../db/schema.ts";
import { vietnamInstant } from "./schedule.ts";
import type { ActionResult } from "./tasks.ts";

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
const { getDay } = await import("./day.ts");
const { createReviewActions, getReview, getPlanning } = await import("./review.ts");
after(async () => { await db.$client.end(); });

function data<T>(result: ActionResult<T>): T {
  assert(result.ok && "data" in result);
  return result.data;
}

const today = "2026-12-31";
const tomorrow = "2027-01-01";
const timed = { plannedDate: today, startTime: "23:50", durationMinutes: 30 };

async function setup(t: import("node:test").TestContext) {
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.insert(user).values([a, b].map(id => ({ id, name: "Test", email: id + "@example.test" })));
  t.after(async () => {
    for (const id of [a, b]) await db.delete(user).where(eq(user.id, id));
  });
  let now = vietnamInstant(today, 1430);
  const actions = createReviewActions({ getUser: async () => ({ id: a }), now: () => now, revalidate() {} });
  async function insert(values: Partial<Task>) {
    const [row] = await db.insert(tasks).values({ userId: a, title: "Test", ...values }).returning();
    return row;
  }
  async function read(id: string) {
    return (await db.select().from(tasks).where(eq(tasks.id, id)))[0];
  }
  return { a, b, actions, insert, read, setNow(at: Date) { now = at; } };
}

test("review and planning isolate users and respect planned dates, due dates and completion day", async t => {
  const { a, b, actions, insert, read, setNow } = await setup(t);
  const now = vietnamInstant(tomorrow, 100);
  setNow(now);
  const due = await insert({ dueDate: "2026-12-28" });
  const old = await insert({ plannedDate: "2026-12-29" });
  const task = await insert({ ...timed, notes: "Test", travelMinutes: 10, remindMinutes: 5, dueDate: "2026-12-27" });
  const future = await insert({ plannedDate: tomorrow, dueDate: today });
  const foreign = await insert({ userId: b, plannedDate: today });
  await insert({ completedAt: now, plannedDate: today });
  await insert({ deletedAt: now, plannedDate: today });
  const review = await getReview(a, now);
  assert.equal(review.nextDay, tomorrow);
  assert.deepEqual(review.tasks.map(x => x.id), [due.id, old.id, task.id]);
  const planning = await getPlanning(a, now);
  assert.deepEqual(planning.inbox.map(x => x.id), [due.id]);
  assert.deepEqual(planning.day.untimed.map(x => x.id), [future.id]);
  assert.equal((await actions.decideTask(foreign.id, { to: "drop" })).ok, false);
  assert.equal((await actions.decideTask(future.id, { to: "done" })).ok, false);
  assert.equal((await actions.decideTask(task.id, { to: "date", date: today })).ok, false);
  for (const decision of [{ to: "date", date: tomorrow }, { to: "date", date: "2027-02-01" },
    { to: "inbox" }, { to: "drop" }, { to: "done" }] as const) {
    const { undo } = data(await actions.decideTask(task.id, decision));
    const changed = await read(task.id);
    if (decision.to === "done") {
      assert((await getDay(a, today, now)).timed.some(x => x.id === task.id && x.done));
    } else if (decision.to === "drop") assert(changed.deletedAt);
    else assert.deepEqual(changed, { ...task, startTime: null, plannedDate: decision.to === "date" ? decision.date : null });
    assert((await actions.undoDecision(undo)).ok);
    assert.deepEqual(await read(task.id), task);
  }
  assert((await actions.decideTask(due.id, { to: "inbox" })).ok);
  assert((await getReview(a, vietnamInstant(tomorrow, 180))).tasks.some(x => x.id === due.id));
  const { undo } = data(await actions.decideTask(task.id, { to: "inbox" }));
  await db.update(tasks).set({ plannedDate: tomorrow }).where(eq(tasks.id, task.id));
  assert.equal((await actions.undoDecision(undo)).ok, false);
  assert.equal((await read(task.id)).plannedDate, tomorrow);
});

test("urgent preview crosses midnight, saves at current minute, retries once and undoes atomically", async t => {
  const { a, actions, insert, read, setNow } = await setup(t);
  const next = await insert({ ...timed, plannedDate: tomorrow, startTime: "00:05" });
  const due = await insert({ dueDate: "2026-12-30" });
  await insert({ ...timed, plannedDate: tomorrow, startTime: "00:20" });
  await db.insert(events).values({ userId: a, title: "Test", date: tomorrow, startTime: "00:30", travelMinutes: 20 });
  const preview = data(await actions.previewUrgent(30));
  assert.equal(preview.startTime, "23:50");
  assert.deepEqual(preview.overlapping.map(x => x.id), [next.id]);
  assert.deepEqual(preview.others.map(x => x.id), [due.id]);
  assert.equal(preview.events.length, 1);
  setNow(vietnamInstant(today, 1431));
  const input = { id: crypto.randomUUID(), title: "Test", durationMinutes: 30,
    displaced: [{ id: next.id, to: "inbox" as const }, { id: due.id, to: "tomorrow" as const }] };
  const results = await Promise.all([actions.addUrgent(input), actions.addUrgent(input)]);
  const undos = results.map(result => data(result).undo).filter(x => x !== null);
  assert.equal(undos.length, 1);
  assert.equal(data(await actions.addUrgent(input)).undo, null);
  assert.equal((await read(input.id)).startTime, "23:51:00");
  assert.equal((await read(next.id)).plannedDate, null);
  assert.equal((await read(due.id)).plannedDate, tomorrow);
  assert((await actions.undoUrgent(undos[0])).ok);
  assert.deepEqual(await read(next.id), next);
  assert.deepEqual(await read(due.id), due);
  assert((await read(input.id)).deletedAt);
  assert.equal(data(await actions.addUrgent(input)).undo, null);
});

test("invalid or stale displacements roll back insertion and prior moves, stale undo changes nothing", async t => {
  const { b, actions, insert, read } = await setup(t);
  const first = await insert({ ...timed, id: "00000000-0000-0000-0000-" + crypto.randomUUID().slice(-12) });
  const second = await insert(timed);
  const reset = { completedAt: null, deletedAt: null, plannedDate: today, userId: second.userId };
  const foreign = await insert({ ...timed, userId: b });
  const input = { id: crypto.randomUUID(), title: "Test", durationMinutes: 30,
    displaced: [first, second].map(({ id }) => ({ id, to: "inbox" as const })) };
  for (const patch of [{ completedAt: new Date() }, { deletedAt: new Date() }, { plannedDate: tomorrow }, { userId: b }]) {
    await db.update(tasks).set({ ...reset, ...patch }).where(eq(tasks.id, second.id));
    assert.equal((await actions.addUrgent(input)).ok, false);
    assert.equal(await read(input.id), undefined);
    assert.deepEqual(await read(first.id), first);
  }
  await db.update(tasks).set(reset).where(eq(tasks.id, second.id));
  for (const patch of [{ id: foreign.id }, { title: " " }, { durationMinutes: 0 }, { id: "bad" },
    { displaced: [input.displaced[0], input.displaced[0]] }, { displaced: [{ id: first.id, to: "drop" }] }]) {
    assert.equal((await actions.addUrgent({ ...input, ...patch } as typeof input)).ok, false);
  }
  assert.equal((await actions.previewUrgent(1.5)).ok, false);
  const { undo } = data(await actions.addUrgent(input));
  assert(undo);
  await db.update(tasks).set({ plannedDate: tomorrow }).where(eq(tasks.id, second.id));
  assert.equal((await actions.undoUrgent(undo)).ok, false);
  assert.equal((await read(first.id)).plannedDate, null);
  assert.equal((await read(input.id)).deletedAt, null);
  const fresh = data(await actions.addUrgent({ ...input, id: crypto.randomUUID(), displaced: [] })).undo;
  assert(fresh);
  await db.update(tasks).set({ title: "Edited" }).where(eq(tasks.id, fresh.id));
  assert.equal((await actions.undoUrgent(fresh)).ok, false);
  assert.equal((await read(fresh.id)).deletedAt, null);
  assert.deepEqual(await read(foreign.id), foreign);
});

test("planning adds undated and future-due Inbox tasks and rejects malformed or foreign undo", async t => {
  const { actions, b, insert, read } = await setup(t);
  const other = createReviewActions({ getUser: async () => ({ id: b }), revalidate() {} });
  for (const dueDate of [null, "2027-01-10"]) {
    const task = await insert({ dueDate });
    const { undo } = data(await actions.decideTask(task.id, { to: "date", date: tomorrow }));
    assert.equal((await other.undoDecision(undo)).ok, false);
    assert.equal((await actions.undoDecision({ ...undo, before: { ...undo.before, startTime: "29:00" } })).ok, false);
    assert.equal((await read(task.id)).plannedDate, tomorrow);
    assert((await actions.undoDecision(undo)).ok);
    assert.deepEqual(await read(task.id), task);
  }
});

test("a previous-day clash expires at save time and urgent tomorrow follows the calendar", async t => {
  const { actions, b, insert, read, setNow } = await setup(t);
  const previous = await insert(timed);
  const current = await insert({ plannedDate: tomorrow });
  setNow(vietnamInstant(tomorrow, 19));
  assert.deepEqual(data(await actions.previewUrgent(30)).overlapping.map(x => x.id), [previous.id]);
  setNow(vietnamInstant(tomorrow, 20));
  const input = { id: crypto.randomUUID(), title: "Test", durationMinutes: 30,
    displaced: [{ id: previous.id, to: "tomorrow" as const }] };
  assert.equal((await actions.addUrgent(input)).ok, false);
  assert.equal(await read(input.id), undefined);
  input.displaced[0].id = current.id;
  const { undo } = data(await actions.addUrgent(input));
  assert(undo);
  assert.equal((await read(current.id)).plannedDate, "2027-01-02");
  const other = createReviewActions({ getUser: async () => ({ id: b }), revalidate() {} });
  assert.equal((await other.undoUrgent(undo)).ok, false);
  assert.equal((await actions.undoUrgent({ ...undo, version: "" })).ok, false);
  assert.equal((await read(input.id)).deletedAt, null);
  assert((await actions.undoUrgent(undo)).ok);
  assert.deepEqual(await read(current.id), current);
});

for (const edit of ["notes", "round trip", "second use"]) {
  test("undo refuses " + edit, async t => {
    const { actions, insert, read } = await setup(t);
    const { id } = await insert(edit === "second use" ? { dueDate: today } : timed);
    const { undo } = data(await actions.decideTask(id, { to: "inbox" }));
    if (edit === "second use") assert((await actions.undoDecision(undo)).ok);
    else if (edit === "notes") await db.update(tasks).set({ notes: "Edited" }).where(eq(tasks.id, id));
    else for (const plannedDate of [tomorrow, null]) await db.update(tasks).set({ plannedDate }).where(eq(tasks.id, id));
    const before = await read(id);
    assert.equal((await actions.undoDecision(undo)).ok, false);
    assert.deepEqual(await read(id), before);
  });
}

test("notes-only edit on one displaced task blocks the entire urgent undo", async t => {
  const { actions, insert, read } = await setup(t);
  const id = crypto.randomUUID();
  const displaced = [await insert(timed), await insert(timed)].map(({ id }) => ({ id, to: "inbox" as const }));
  const { undo } = data(await actions.addUrgent({ id, title: "Test", durationMinutes: 30, displaced }));
  assert(undo);
  await db.update(tasks).set({ notes: "Edited" }).where(eq(tasks.id, undo.displaced[1].id));
  assert.equal((await actions.undoUrgent(undo)).ok, false);
  assert.equal((await read(id)).deletedAt, null);
  for (const item of displaced) assert.equal((await read(item.id)).plannedDate, null);
});

test("both displacement lists reject 101 entries before authentication and accept 100", async () => {
  let calls = 0;
  const actions = createReviewActions({ getUser: async () => { calls++; return null; }, revalidate() {} });
  const id = crypto.randomUUID();
  const before = { plannedDate: today, startTime: null, completedAt: null, deleted: false };
  const displaced = Array.from({ length: 101 }, () => ({ id: crypto.randomUUID(), to: "inbox" as const, version: "1", before }));
  for (const count of [101, 100]) {
    const input = { id, title: "Test", durationMinutes: 30, version: "1", displaced: displaced.slice(0, count) };
    await actions.addUrgent(input);
    await actions.undoUrgent(input);
    assert.equal(calls, count === 101 ? 0 : 2);
  }
});

test("opposite displacement orders commit exactly one complete urgent draft", async t => {
  const { actions, insert, read } = await setup(t);
  const rows = [await insert(timed), await insert(timed)];
  const drafts = (["inbox", "tomorrow"] as const).map(to => ({
    id: crypto.randomUUID(), title: "Test", durationMinutes: 30,
    displaced: (to === "inbox" ? rows : [...rows].reverse()).map(({ id }) => ({ id, to })),
  }));
  const results = await Promise.all(drafts.map(input => actions.addUrgent(input)));
  const winner = results.findIndex(result => result.ok);
  assert.equal(results.filter(result => result.ok).length, 1);
  const loser = results[1 - winner];
  assert(!loser.ok && loser.code === "invalid");
  assert.equal(await read(drafts[1 - winner].id), undefined);
  assert(await read(drafts[winner].id));
  for (const row of rows) assert.equal((await read(row.id)).plannedDate, winner === 0 ? null : tomorrow);
  const { undo } = data(results[winner]);
  assert(undo && (await actions.undoUrgent(undo)).ok);
  for (const row of rows) assert.deepEqual(await read(row.id), row);
});

test("today bulk actions are atomic, owner scoped and use the calendar date before 03:00", async t => {
  const { b, actions, insert, read, setNow } = await setup(t);
  setNow(vietnamInstant(today, 30));
  const a = await insert(timed);
  const old = await insert({ plannedDate: "2026-12-30" });
  const foreign = await insert({ userId: b, plannedDate: today });
  const ids = [a.id, old.id];
  const done = { to: "done" } as const;
  assert.equal((await actions.updateTodayTasks([...ids, foreign.id], today, done)).ok, false);
  assert.equal((await read(a.id)).completedAt, null);
  assert.equal((await actions.updateTodayTasks(ids, today, { to: "date", date: today })).ok, false);
  assert.ok((await actions.updateTodayTasks(ids, today, { to: "date", date: tomorrow })).ok);
  assert.equal((await read(a.id)).startTime, null);
  assert.equal((await read(old.id)).plannedDate, tomorrow);
  assert.equal((await actions.updateTodayTasks(ids, today, done)).ok, false);
  setNow(vietnamInstant(tomorrow, 30));
  assert.equal((await actions.updateTodayTasks(ids, today, done)).ok, false);
  assert.ok((await actions.updateTodayTasks([a.id], tomorrow, done)).ok);
  assert.deepEqual((await read(a.id)).completedAt, vietnamInstant(tomorrow, 30));
  assert.ok((await actions.updateTodayTasks([old.id], tomorrow, { to: "inbox" })).ok);
  assert.equal((await read(old.id)).plannedDate, null);
});
