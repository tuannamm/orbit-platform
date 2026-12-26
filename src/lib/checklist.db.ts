import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { taskSeries, tasks, user } from "../db/schema.ts";
import type { ChecklistItem } from "./checklist.ts";
import type { ActionResult } from "./tasks.ts";
import { vietnamInstant } from "./schedule.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) {
  throw Error("Local database required");
}
process.env.DATABASE_URL = url.href;
process.env.QSTASH_URL = "http://127.0.0.1:1";

const { db } = await import("../db/index.ts");
const { createActions } = await import("./day.ts");
const { createChecklistActions, CHECKLIST_LIMIT } = await import("./checklist.ts");
const { createSeriesActions } = await import("./series.ts");
const { createClearDataActions } = await import("./clear-data.ts");
const { exportData } = await import("./export.ts");

after(() => db.$client.end());

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function unwrap<T>(result: ActionResult<T>): T {
  assert(result.ok && "data" in result, JSON.stringify(result));
  return result.data;
}

const today = "2026-12-26";
const now = vietnamInstant(today, 10 * 60);

async function setup(t: TestContext) {
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  await db.insert(user).values([a, b].map((id) => ({ id, name: "Checklist Test", email: `${id}@cl.test` })));
  t.after(() => db.delete(user).where(inArray(user.id, [a, b])));
  const depsA = { getUser: async () => ({ id: a }), revalidate() {}, now: () => now };
  const depsB = { getUser: async () => ({ id: b }), revalidate() {}, now: () => now };
  return {
    a,
    b,
    actionsA: {
      ...createActions(depsA),
      ...createChecklistActions(depsA),
      ...createSeriesActions(depsA),
      ...createClearDataActions(depsA),
    },
    actionsB: {
      ...createActions(depsB),
      ...createChecklistActions(depsB),
      ...createSeriesActions(depsB),
    },
  };
}

async function getChecklist(taskId: string): Promise<ChecklistItem[]> {
  const [row] = await db.select({ checklist: tasks.checklist }).from(tasks).where(eq(tasks.id, taskId));
  return row.checklist;
}

test("schema rejects non-array and >50 checklist items on tasks and task_series", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Schema task", durationMinutes: "30" }))).ok);
  const hasConstraint = (name: string) => (error: unknown) =>
    error instanceof Error && (error.cause as { constraint?: string } | undefined)?.constraint === name;
  await assert.rejects(
    db.execute(sql`update tasks set checklist = '{"a":1}'::jsonb where id = ${taskId}`),
    hasConstraint("tasks_checklist_array"),
  );
  const tooMany = Array.from({ length: CHECKLIST_LIMIT + 1 }, (_, i) => ({
    id: crypto.randomUUID(),
    text: `Item ${i}`,
    done: false,
  }));
  await assert.rejects(
    db.execute(sql`update tasks set checklist = ${JSON.stringify(tooMany)}::jsonb where id = ${taskId}`),
    hasConstraint("tasks_checklist_array"),
  );
  const [series] = await db.insert(taskSeries).values({
    userId: x.a,
    startDate: today,
    createdUntil: today,
    title: "Schema series",
  }).returning();
  await assert.rejects(
    db.execute(sql`update task_series set checklist = '123'::jsonb where id = ${series.id}`),
    hasConstraint("task_series_checklist_array"),
  );
  await assert.rejects(
    db.execute(sql`update task_series set checklist = ${JSON.stringify(tooMany)}::jsonb where id = ${series.id}`),
    hasConstraint("task_series_checklist_array"),
  );
});

test("CRUD, idempotency, limits, two-user isolation, and updateTask leaves checklist untouched", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Prepare trip", durationMinutes: "30" }))).ok);

  const id1 = crypto.randomUUID();
  const id2 = crypto.randomUUID();
  const id3 = crypto.randomUUID();

  // Add batch (including duplicate id inside batch)
  const added = unwrap(await x.actionsA.addChecklistItems(taskId, [
    { id: id1, text: "Passport" },
    { id: id2, text: "Tickets" },
    { id: id1, text: "Passport dup" },
  ]));
  assert.deepEqual(added.items, [
    { id: id1, text: "Passport", done: false },
    { id: id2, text: "Tickets", done: false },
  ]);

  // Idempotent retry
  const addedAgain = unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: id1, text: "Passport" }]));
  assert.equal(addedAgain.items.length, 2);

  // Add single
  unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: id3, text: "Charger" }]));

  // Toggle & idempotent toggle
  const toggled = unwrap(await x.actionsA.toggleChecklistItem(taskId, id1, true));
  assert.equal(toggled.items[0].done, true);
  const toggledAgain = unwrap(await x.actionsA.toggleChecklistItem(taskId, id1, true));
  assert.equal(toggledAgain.items[0].done, true);

  // Rename
  const renamed = unwrap(await x.actionsA.renameChecklistItem(taskId, id2, "Boarding pass"));
  assert.equal(renamed.items[1].text, "Boarding pass");

  // Move up/down & idempotent repeat
  const movedUp = unwrap(await x.actionsA.moveChecklistItem(taskId, id3, "up", id2));
  assert.deepEqual(movedUp.items.map((i) => i.id), [id1, id3, id2]);
  const repeatUp = unwrap(await x.actionsA.moveChecklistItem(taskId, id3, "up", id2));
  assert.deepEqual(repeatUp.items.map((i) => i.id), [id1, id3, id2]);
  assert.equal("seriesApply" in repeatUp, false);
  const atTop = unwrap(await x.actionsA.moveChecklistItem(taskId, id1, "up", id1));
  assert.deepEqual(atTop.items.map((i) => i.id), [id1, id3, id2]);
  const movedDown = unwrap(await x.actionsA.moveChecklistItem(taskId, id1, "down", id3));
  assert.deepEqual(movedDown.items.map((i) => i.id), [id3, id1, id2]);
  const repeatDown = unwrap(await x.actionsA.moveChecklistItem(taskId, id1, "down", id3));
  assert.deepEqual(repeatDown.items.map((i) => i.id), [id3, id1, id2]);

  // Two-user isolation: user B cannot mutate user A's checklist
  assert.equal((await x.actionsB.addChecklistItems(taskId, [{ id: crypto.randomUUID(), text: "Hack" }])).ok, false);
  assert.equal((await x.actionsB.toggleChecklistItem(taskId, id1, false)).ok, false);
  assert.equal((await x.actionsB.renameChecklistItem(taskId, id1, "Hack")).ok, false);
  assert.equal((await x.actionsB.moveChecklistItem(taskId, id1, "down", id2)).ok, false);
  assert.equal((await x.actionsB.deleteChecklistItem(taskId, id1)).ok, false);

  // Save changes (updateTask) never touches checklist
  assert((await x.actionsA.updateTask(taskId, form({ title: "Prepare trip updated", notes: "Some notes" }))).ok);
  assert.deepEqual(await getChecklist(taskId), [
    { id: id3, text: "Charger", done: false },
    { id: id1, text: "Passport", done: true },
    { id: id2, text: "Boarding pass", done: false },
  ]);

  // Delete & idempotent delete & undo (restore) & idempotent restore
  const del = unwrap(await x.actionsA.deleteChecklistItem(taskId, id1));
  assert.deepEqual(del.items.map((i) => i.id), [id3, id2]);
  assert(del.undo);
  const delAgain = unwrap(await x.actionsA.deleteChecklistItem(taskId, id1));
  assert.deepEqual(delAgain.items.map((i) => i.id), [id3, id2]);
  assert.equal(delAgain.undo, undefined);

  const restored = unwrap(await x.actionsA.restoreChecklistItem(del.undo));
  assert.deepEqual(restored.items, [
    { id: id3, text: "Charger", done: false },
    { id: id1, text: "Passport", done: true },
    { id: id2, text: "Boarding pass", done: false },
  ]);
  const restoredAgain = unwrap(await x.actionsA.restoreChecklistItem(del.undo));
  assert.equal(restoredAgain.items.length, 3);

  // Limit 50 items, 51st rejected
  const remaining = Array.from({ length: CHECKLIST_LIMIT - 3 }, (_, i) => ({
    id: crypto.randomUUID(),
    text: `Extra ${i}`,
  }));
  assert((await x.actionsA.addChecklistItems(taskId, remaining)).ok);
  assert.equal((await getChecklist(taskId)).length, CHECKLIST_LIMIT);
  const over = await x.actionsA.addChecklistItems(taskId, [{ id: crypto.randomUUID(), text: "Overflow" }]);
  assert.deepEqual(over, { ok: false, code: "invalid", error: "checklistLimit" });
});

test("ticking all items does not complete task; completing task preserves items", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Checklist vs task", durationMinutes: "30" }))).ok);
  const i1 = crypto.randomUUID();
  const i2 = crypto.randomUUID();
  unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: i1, text: "A" }, { id: i2, text: "B" }]));
  unwrap(await x.actionsA.toggleChecklistItem(taskId, i1, true));
  unwrap(await x.actionsA.toggleChecklistItem(taskId, i2, true));

  const [row1] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.equal(row1.completedAt, null);

  assert((await x.actionsA.setTaskDone(taskId, true)).ok);
  const [row2] = await db.select().from(tasks).where(eq(tasks.id, taskId));
  assert.notEqual(row2.completedAt, null);
  assert.deepEqual(row2.checklist.map((i) => i.done), [true, true]);
});

test("concurrent tabs adding, toggling, renaming, and deleting do not overwrite each other", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Concurrent task", durationMinutes: "30" }))).ok);
  const idA = crypto.randomUUID();
  const idB = crypto.randomUUID();
  unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: idA, text: "A" }, { id: idB, text: "B" }]));

  const idC = crypto.randomUUID();
  const idD = crypto.randomUUID();
  await Promise.all([
    x.actionsA.addChecklistItems(taskId, [{ id: idC, text: "C" }]),
    x.actionsA.addChecklistItems(taskId, [{ id: idD, text: "D" }]),
    x.actionsA.toggleChecklistItem(taskId, idA, true),
    x.actionsA.renameChecklistItem(taskId, idB, "B renamed"),
  ]);

  const final = await getChecklist(taskId);
  assert.equal(final.length, 4);
  assert.equal(final.find((i) => i.id === idA)?.done, true);
  assert.equal(final.find((i) => i.id === idB)?.text, "B renamed");
  assert(final.some((i) => i.id === idC));
  assert(final.some((i) => i.id === idD));

  // Moving a deleted item, past a deleted neighbour, or concurrently from two tabs succeeds cleanly
  const missingId = crypto.randomUUID();
  const movedMissing = unwrap(await x.actionsA.moveChecklistItem(taskId, missingId, "up", idA));
  assert.equal(movedMissing.items.length, 4);
  const movedPastMissing = unwrap(await x.actionsA.moveChecklistItem(taskId, idB, "up", missingId));
  assert.equal(movedPastMissing.items.length, 4);
  const [r1, r2] = await Promise.all([
    x.actionsA.moveChecklistItem(taskId, idB, "up", idA),
    x.actionsA.moveChecklistItem(taskId, idC, "up", idB),
  ]);
  assert(r1.ok && r2.ok);
  assert.equal((await getChecklist(taskId)).length, 4);
});

test("duplicate checklist texts stay distinct while retries reuse ids", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Duplicates", durationMinutes: "30" }))).ok);

  const dup1 = crypto.randomUUID();
  const dup2 = crypto.randomUUID();
  const first = unwrap(await x.actionsA.addChecklistItems(taskId, [
    { id: dup1, text: "Check room" },
    { id: dup2, text: "Check room" },
  ]));
  assert.equal(first.items.length, 2);

  // Retry of the exact same unchanged payload produces zero duplicates
  const retried = unwrap(await x.actionsA.addChecklistItems(taskId, [
    { id: dup1, text: "Check room" },
    { id: dup2, text: "Check room" },
  ]));
  assert.equal(retried.items.length, 2);

  // Three equal lines plus one matching an existing item all persist distinctly
  const three = unwrap(await x.actionsA.addChecklistItems(taskId, [
    { id: crypto.randomUUID(), text: "Check room" },
    { id: crypto.randomUUID(), text: "Check room" },
    { id: crypto.randomUUID(), text: "Check room" },
  ]));
  assert.equal(three.items.length, 5);
  assert.equal(new Set(three.items.map((item) => item.id)).size, 5);
  assert.equal(three.items.filter((item) => item.text === "Check room").length, 5);
});

test("repeating series copies checklist template open and applies changes to matching later sessions", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Weekly class", plannedDate: "2026-12-29", durationMinutes: "30" }))).ok);
  const i1 = crypto.randomUUID();
  const i2 = crypto.randomUUID();
  unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: i1, text: "Pack book" }, { id: i2, text: "Review notes" }]));
  unwrap(await x.actionsA.toggleChecklistItem(taskId, i1, true));

  // Turn on weekly repeat
  assert((await x.actionsA.updateTask(taskId, form({ repeatsWeekly: "true" }))).ok);
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  assert(series);
  // Series template always has done: false
  assert.deepEqual(series.checklist, [
    { id: i1, text: "Pack book", done: false },
    { id: i2, text: "Review notes", done: false },
  ]);

  const sessions = await db.select().from(tasks).where(and(eq(tasks.seriesId, series.id), isNull(tasks.deletedAt))).orderBy(asc(tasks.seriesDate));
  assert(sessions.length >= 3);
  // Original task keeps its done state
  assert.equal(sessions[0].checklist[0].done, true);
  // Future sessions start with all items open
  assert.deepEqual(sessions[1].checklist, [
    { id: i1, text: "Pack book", done: false },
    { id: i2, text: "Review notes", done: false },
  ]);

  // Ticking never offers seriesApply
  const toggled = unwrap(await x.actionsA.toggleChecklistItem(sessions[0].id, i2, true));
  assert.equal("seriesApply" in toggled, false);

  // Tick i1 in session 1 so we can prove applyToLater preserves done state on surviving IDs
  unwrap(await x.actionsA.toggleChecklistItem(sessions[1].id, i1, true));
  // Customize session 2 so it diverges from template (should be skipped by applyToLater)
  unwrap(await x.actionsA.addChecklistItems(sessions[2].id, [{ id: crypto.randomUUID(), text: "Custom only" }]));

  // Rename i1 in session 0 and apply to later
  const renamed = unwrap(await x.actionsA.renameChecklistItem(sessions[0].id, i1, "Pack workbook"));
  assert.deepEqual(renamed.seriesApply, { taskId: sessions[0].id, seriesId: series.id, fields: ["checklist"] });
  assert((await x.actionsA.applyToLaterSessions(renamed.seriesApply!)).ok);

  const afterApply = await db.select().from(tasks).where(and(eq(tasks.seriesId, series.id), isNull(tasks.deletedAt))).orderBy(asc(tasks.seriesDate));
  assert.deepEqual(afterApply[1].checklist, [
    { id: i1, text: "Pack workbook", done: true },
    { id: i2, text: "Review notes", done: false },
  ]);
  // Diverged session 2 was untouched
  assert.equal(afterApply[2].checklist.length, 3);
  assert.equal(afterApply[2].checklist[0].text, "Pack book");

  // Delete item on repeating session returns both undo and seriesApply
  const deleted = unwrap(await x.actionsA.deleteChecklistItem(sessions[0].id, i2));
  assert(deleted.undo);
  assert.deepEqual(deleted.seriesApply, { taskId: sessions[0].id, seriesId: series.id, fields: ["checklist"] });
  assert((await x.actionsA.applyToLaterSessions(deleted.seriesApply!)).ok);

  const afterDeleteApply = await db.select().from(tasks).where(and(eq(tasks.seriesId, series.id), isNull(tasks.deletedAt))).orderBy(asc(tasks.seriesDate));
  assert.deepEqual(afterDeleteApply[1].checklist, [
    { id: i1, text: "Pack workbook", done: true },
  ]);
  // Diverged session 2 still untouched
  assert.equal(afterDeleteApply[2].checklist.length, 3);
  assert.equal(afterDeleteApply[2].checklist[0].text, "Pack book");
});

test("delete task undo, export, and clear data handle checklists", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Export me", durationMinutes: "30" }))).ok);
  const i1 = crypto.randomUUID();
  unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: i1, text: "Keep me" }]));

  // Export includes checklist
  const exported = await exportData(x.a, now);
  const found = exported.tasks.find((task) => task.id === taskId);
  assert.deepEqual(found?.checklist, [{ id: i1, text: "Keep me", done: false }]);
  assert.equal((await exportData(x.b, now)).tasks.length, 0);

  // Soft delete & undo brings checklist back
  assert((await x.actionsA.deleteTask(taskId)).ok);
  assert.equal((await exportData(x.a, now)).tasks.length, 0);
  assert((await x.actionsA.restoreTask(taskId)).ok);
  assert.deepEqual(await getChecklist(taskId), [{ id: i1, text: "Keep me", done: false }]);

  // Clear data removes everything
  assert((await x.actionsA.clear()).ok);
  assert.equal((await exportData(x.a, now)).tasks.length, 0);
});

test("reorder checklist across distance > 1 is idempotent and survives concurrent edits in another tab", async (t) => {
  const x = await setup(t);
  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Reorder me", durationMinutes: "30" }))).ok);
  const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  unwrap(await x.actionsA.addChecklistItems(taskId, ids.map((id, i) => ({ id, text: `Item ${i + 1}` }))));

  // Tab 1 drags Item 5 (index 4) up before Item 2 (index 1); repeat call changes nothing.
  const movedUp = unwrap(await x.actionsA.moveChecklistItem(taskId, ids[4], "up", ids[1]));
  assert.deepEqual(movedUp.items.map((i) => i.id), [ids[0], ids[4], ids[1], ids[2], ids[3]]);
  const repeatUp = unwrap(await x.actionsA.moveChecklistItem(taskId, ids[4], "up", ids[1]));
  assert.deepEqual(repeatUp.items.map((i) => i.id), [ids[0], ids[4], ids[1], ids[2], ids[3]]);

  // Tab 2 deletes Item 3 and adds Item 6 while Tab 1 still holds stale order and drags Item 1 down after Item 4.
  unwrap(await x.actionsA.deleteChecklistItem(taskId, ids[2]));
  const id6 = crypto.randomUUID();
  unwrap(await x.actionsA.addChecklistItems(taskId, [{ id: id6, text: "Item 6" }]));
  const movedDown = unwrap(await x.actionsA.moveChecklistItem(taskId, ids[0], "down", ids[3]));
  assert.deepEqual(movedDown.items.map((i) => i.id), [ids[4], ids[1], ids[3], ids[0], id6]);

  // Repeated send changes nothing; moving over a deleted item is a safe no-op.
  const repeatDown = unwrap(await x.actionsA.moveChecklistItem(taskId, ids[0], "down", ids[3]));
  assert.deepEqual(repeatDown.items.map((i) => i.id), [ids[4], ids[1], ids[3], ids[0], id6]);
  const staleOver = unwrap(await x.actionsA.moveChecklistItem(taskId, ids[4], "down", ids[2]));
  assert.deepEqual(staleOver.items.map((i) => i.id), [ids[4], ids[1], ids[3], ids[0], id6]);
});
