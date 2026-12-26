import assert from "node:assert/strict";
import { after, test } from "node:test";
import { eq } from "drizzle-orm";
import { tasks, user } from "../db/schema.ts";
import { taskPriority, isTodayTask } from "./matrix.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) throw Error("Local TEST_DATABASE_URL required");
process.env.DATABASE_URL = url;
const { db } = await import("../db/index.ts");
const { createActions, getDay } = await import("./day.ts");
const { createReviewActions, getPlanning } = await import("./review.ts");
const { exportData } = await import("./export.ts");
after(() => db.$client.end());
const today = "2026-12-26";
const now = new Date(`${today}T12:00:00+07:00`);

function form(entries: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

async function setup(t: import("node:test").TestContext) {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a, b].map(id => ({ id, name: "Matrix", email: `${id}@matrix.test` })));
  t.after(async () => { for (const id of [a, b]) await db.delete(user).where(eq(user.id, id)); });
  const deps = { getUser: async () => ({ id: a }), revalidate() {}, now: () => now };
  return {
    a, b, actions: createActions(deps), review: createReviewActions(deps),
    async insert(values: Partial<typeof tasks.$inferInsert> = {}) {
      return (await db.insert(tasks).values({ userId: a, title: "Matrix task", remindMinutes: null, ...values }).returning())[0];
    },
    async read(id: string) { return (await db.select().from(tasks).where(eq(tasks.id, id)))[0]; },
  };
}

test("unrelated edits preserve null importance and manual urgency; ownership and validation isolate two users", async t => {
  const { a, b, actions, insert, read } = await setup(t);
  const row = await insert({ urgent: false, dueDate: today, durationMinutes: 30 });
  for (const patch of ([{ title: "Renamed" }, { notes: "Notes" }, { plannedDate: today }, { dueDate: "2026-12-27" }] as Record<string, string>[])) {
    assert.equal((await actions.updateTask(row.id, form(patch))).ok, true);
    assert.equal((await read(row.id)).important, null);
    assert.equal((await read(row.id)).urgent, false);
  }
  const foreign = await insert({ userId: b });
  assert.equal((await actions.updateTask(foreign.id, form({ important: "true" }))).ok, false);
  assert.equal((await read(foreign.id)).important, null);
  assert.equal((await actions.updateTask(row.id, form({ urgent: "yes" }))).ok, false);
  assert.equal((await actions.updateTask(row.id, form({ important: "true", urgent: "true" }))).ok, true);
  assert.equal((await read(row.id)).urgent, null);
  assert.equal((await actions.updateTask(row.id, form({ important: "", urgent: "false" }))).ok, true);
  assert.equal((await read(row.id)).important, null);
  assert.equal((await read(row.id)).urgent, false);
  assert.equal((await actions.updateTask(row.id, form({ urgent: "" }))).ok, true);
  assert.equal((await read(row.id)).urgent, null);
  assert.equal((await read(row.id)).userId, a);
});

test("urgent now and later forms store true urgency without classifying importance", async t => {
  const { actions, review, read } = await setup(t);
  const id = crypto.randomUUID();
  assert.equal((await actions.addTask(form({ id, title: "Urgent later", urgent: "true", durationMinutes: "30", remindMinutes: "" }))).ok, true);
  assert.equal((await read(id)).urgent, true);
  assert.equal((await read(id)).important, null);
  const automaticId = crypto.randomUUID();
  assert.equal((await actions.addTask(form({ id: automaticId, title: "Near due date", dueDate: today, urgent: "true", durationMinutes: "30", remindMinutes: "" }))).ok, true);
  assert.equal((await read(automaticId)).urgent, null);
  const nowId = crypto.randomUUID();
  assert.equal((await review.addUrgent({ id: nowId, title: "Urgent now", durationMinutes: 30, displaced: [] })).ok, true);
  assert.equal((await read(nowId)).urgent, true);
  assert.equal((await read(nowId)).important, null);
});

test("planning puts important Inbox tasks first while keeping the previous order within both groups", async t => {
  const { a, insert } = await setup(t);
  const old = await insert({ createdAt: new Date("2026-01-01Z") });
  const unimportant = await insert({ important: false, createdAt: new Date("2026-01-02Z") });
  const important = await insert({ important: true, createdAt: new Date("2026-01-03Z") });
  const important2 = await insert({ important: true, createdAt: new Date("2026-01-04Z") });
  assert.deepEqual((await getPlanning(a, now)).inbox.map(row => row.id), [important.id, important2.id, old.id, unimportant.id]);
});

test("exports include null, true and false priority fields for only the owning user", async t => {
  const { a, b, insert } = await setup(t);
  const rows = await Promise.all([insert(), insert({ important: true, urgent: true }), insert({ important: false, urgent: false })]);
  await insert({ userId: b, important: true });
  const data = await exportData(a, now);
  assert.equal(data.tasks.length, 3);
  for (const row of rows) {
    const exported = data.tasks.find(task => task.id === row.id)!;
    assert.equal(exported.important, row.important);
    assert.equal(exported.urgent, row.urgent);
  }
});

test("today matrix filter equals the Today screen open tasks and excludes completed and future tasks", async t => {
  const { a, insert } = await setup(t);
  await Promise.all([
    insert({ plannedDate: today, startTime: "09:00", durationMinutes: 30 }),
    insert({ plannedDate: today }), insert({ dueDate: today }), insert({ plannedDate: "2026-12-25" }),
    insert({ dueDate: "2026-12-25" }), insert({ plannedDate: "2026-12-27", dueDate: "2026-12-25" }),
    insert(), insert({ plannedDate: today, completedAt: now }), insert({ plannedDate: today, deletedAt: now }),
  ]);
  const day = await getDay(a, today, now);
  const ids = new Set([...day.overdue, ...day.untimed, ...day.timed.flatMap(item => item.kind === "task" && !item.done ? [item.task] : [])].map(task => task.id));
  const all = await db.select().from(tasks).where(eq(tasks.userId, a));
  const matrix = all.filter(row => !row.completedAt && !row.deletedAt && isTodayTask(row, today));
  assert.deepEqual(new Set(matrix.map(task => task.id)), ids);
  assert.ok(matrix.every(row => taskPriority(row, today).quadrant === "unsorted"));
});
