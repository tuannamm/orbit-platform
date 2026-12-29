import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, inArray, sql } from "drizzle-orm";
import { events, projects, tasks, user, eventCancellations } from "../db/schema.ts";
import { exportData } from "./export.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { getCategories, createCategoryActions, createDefaultCategories } = await import("./categories.ts");
const { getRange } = await import("./calendar.ts");
const { getOverview, topCategories } = await import("./overview.ts");
const { createActions, getDay, getMonthCounts } = await import("./day.ts");
const { createReviewActions } = await import("./review.ts");
after(() => db.$client.end());

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function setup(t: TestContext) {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a,b].map(id => ({ id, name: id, email: id + "@example.test" })));
  t.after(() => db.delete(user).where(inArray(user.id, [a,b])));
  await createDefaultCategories(a);
  await createDefaultCategories(b);
  const deps = { getUser: async () => ({ id: a }), revalidate() {} };
  return { a, b, ...createCategoryActions(deps), ...createActions(deps), ...createReviewActions(deps) };
}

test("category ownership, assignment, reorder and stale undo", async t => {
  const x = await setup(t);
  const [own, other] = await getCategories(x.a);
  const [foreign] = await getCategories(x.b);
  const fields = form({ name: "New", color: "blue" });
  assert.equal((await x.updateCategory(foreign.id, fields)).ok, false);
  assert.equal((await x.moveCategory(foreign.id, "up")).ok, false);
  assert.equal((await x.deleteCategory(foreign.id)).ok, false);
  assert.equal((await x.moveCategory(other.id, "up")).ok, true);
  assert.equal((await getCategories(x.a))[0].id, other.id);
  const input = { title: "x", categoryId: foreign.id, date: "2026-12-31", startTime: "23:40", plannedDate: "2026-12-31", durationMinutes: "45" };
  assert.equal((await x.addTask(form(input))).ok, false);
  assert.equal((await x.addEvent(form(input))).ok, false);
  const urgent = { id: crypto.randomUUID(), title: "x", durationMinutes: 15, displaced: [] };
  assert.equal((await x.addUrgent({ ...urgent, categoryId: foreign.id })).ok, false);
  const task = crypto.randomUUID(), event = crypto.randomUUID();
  assert.equal((await x.addTask(form({ ...input, id: task, categoryId: own.id }))).ok, true);
  assert.equal((await x.addEvent(form({ ...input, id: event, categoryId: own.id }))).ok, true);
  assert.equal((await x.updateTask(task, form(input))).ok, false);
  assert.equal((await x.updateEvent(event, form(input))).ok, false);
  assert.equal((await x.updateTask(task, form({ notes: "x" }))).ok, true);
  const data = await exportData(x.a);
  assert.equal(data.tasks[0].categoryId, own.id);
  assert.equal(data.events[0].categoryId, own.id);
  assert.equal(data.categories.length, 4);
  const deleted = await x.deleteCategory(own.id);
  assert.ok(deleted.ok);
  const second = createCategoryActions({ getUser: async () => ({ id: x.b }), revalidate() {} });
  assert.equal((await second.restoreCategory(deleted.data.undo)).ok, false);
  assert.equal((await exportData(x.a)).tasks[0].categoryId, null);
  await x.updateTask(task, form({ categoryId: other.id }));
  assert.equal((await x.restoreCategory(deleted.data.undo)).ok, true);
  const restored = await exportData(x.a);
  assert.equal(restored.tasks[0].categoryId, other.id);
  assert.equal(restored.events[0].categoryId, own.id);
  assert.equal((await x.updateEvent(event, form({ categoryId: "" }))).ok, true);
  assert.equal((await exportData(x.a)).events[0].categoryId, null);
});

test("defaults, validation, duplicate names and concurrent limit", async t => {
  const x = await setup(t);
  await createDefaultCategories(x.a);
  const defaults = await getCategories(x.a);
  assert.equal(defaults.length, 4);
  for (const name of [" ", "x".repeat(41), " WORK "]) {
    assert.equal((await x.addCategory(form({ name, color: "red" }))).ok, false);
  }
  assert.equal((await x.addCategory(form({ name: "x", color: "unknown" }))).ok, false);
  for (const row of defaults) assert.ok((await x.deleteCategory(row.id)).ok);
  assert.equal((await getCategories(x.a)).length, 0);
  const results = await Promise.all(Array.from({length: 22}, (_, i) => x.addCategory(form({ name: String(i), color: "pink" }))));
  assert.equal(results.filter(r => r.ok).length, 20);
  assert.equal((await getCategories(x.b)).length, 4);
});

test("bounded range, cancelled series, midnight and year change", async t => {
  const {a,b} = await setup(t);
  await assert.rejects(getRange(a, "2026-12-31", "2027-02-11"));
  await assert.rejects(getRange(a, "2027-01-01", "2026-12-31"));
  const [series] = await db.insert(events).values({ userId:a, title:"x", date:"2026-12-31", startTime:"23:45", repeatsWeekly:true, repeatUntil:"2027-01-14" }).returning();
  await db.insert(eventCancellations).values({eventId:series.id,date:"2027-01-07"});
  await db.insert(tasks).values([a,b].map(userId => ({userId,title:"x",plannedDate:"2027-01-01", startTime:"00:15",durationMinutes:30,travelMinutes:45})));
  const rows = await getRange(a,"2026-12-31","2027-02-10");
  assert.deepEqual(rows.map(r => r.date),["2026-12-31","2027-01-01","2027-01-14"]);
  assert.ok(rows[0].endsNextDay && rows[1].leavesPreviousDay);
  assert.equal(rows[1].leaveTime,"23:30");
});

test("Vietnam week, planned hours, travel, attention and volume", async t => {
  const {a,b} = await setup(t);
  const now = new Date("2027-01-03T17:00:00Z");
  const [{id: categoryId}] = await getCategories(a);
  await db.execute(sql`insert into tasks(user_id,title,created_at,due_date) select ${a},'x','2026-12-01','2026-12-31' from generate_series(1,5000)`);
  await db.insert(tasks).values([
    {userId:a,title:"x",createdAt:new Date(+now-7*86400000)},
    {userId:b,title:"x",createdAt:new Date(0)},
    {userId:a,title:"x",plannedDate:"2026-12-01",startTime:"09:00",durationMinutes:45,travelMinutes:30,completedAt:now,categoryId},
  ]);
  await db.insert(events).values(["2027-01-03","2027-01-04"].map(date => ({userId:a,title:"x",date,startTime:"02:00",travelMinutes:15})));
  const sun = await getOverview(a,new Date(+now-1));
  assert.equal(sun.week.from,"2026-12-28");
  assert.deepEqual(sun.week.minutesByCategory,[{categoryId:null,doneMinutes:60,totalMinutes:60}]);
  const mon = await getOverview(a,now);
  assert.equal(mon.week.from,"2027-01-04");
  assert.equal(mon.week.doneTasks,1);
  assert.deepEqual(mon.week.minutesByCategory,[{categoryId:null,doneMinutes:0,totalMinutes:60},{categoryId,doneMinutes:45,totalMinutes:45}]);
  assert.equal(mon.load[0].minutes,75);
  assert.equal(mon.upcoming.length,1);
  assert.equal(mon.attention.oldInboxCount,5000);
  assert.equal(mon.attention.overdueCount,5000);
  assert.equal(mon.attention.oldInbox.length,5);
  assert.equal(mon.attention.overdue.length,5);
});

test("undo follows assignment edits only, including a change back to none", async t => {
  const x = await setup(t);
  const [own, other] = await getCategories(x.a);
  const [first, second] = await db.insert(tasks).values([1, 2].map(() => ({
    userId: x.a, title: "x", categoryId: own.id, durationMinutes: 30,
  }))).returning({ id: tasks.id });
  const deleted = await x.deleteCategory(own.id);
  assert.ok(deleted.ok);
  assert.ok((await x.updateTask(first.id, form({ notes: "y" }))).ok);
  assert.ok((await x.updateTask(second.id, form({ categoryId: other.id }))).ok);
  assert.ok((await x.updateTask(second.id, form({ categoryId: "" }))).ok);
  assert.ok((await x.restoreCategory(deleted.data.undo)).ok);
  const rows = await db.select({ id: tasks.id, category: tasks.categoryId }).from(tasks).where(eq(tasks.userId, x.a));
  assert.equal(rows.find(row => row.id === first.id)?.category, own.id);
  assert.equal(rows.find(row => row.id === second.id)?.category, null);
});

test("review and urgent undo leave categories intact", async t => {
  const x = await setup(t);
  const [category, other] = await getCategories(x.a);
  const categoryId = category.id;
  assert.ok((await x.updateCategory(categoryId, form({ name: "Work", color: "slate" }))).ok);
  assert.equal((await x.updateCategory(other.id, form({ name: "work", color: "red" }))).ok, false);
  const [row] = await db.insert(tasks).values({
    userId: x.a, categoryId, plannedDate: "2020-01-01", title: "x",
  }).returning({ id: tasks.id });
  const decision = await x.decideTask(row.id, { to: "inbox" });
  assert.ok(decision.ok);
  assert.ok((await x.undoDecision(decision.data.undo)).ok);
  const id = crypto.randomUUID();
  const urgent = await x.addUrgent({ id, title: "x", categoryId, durationMinutes: 15, displaced: [] });
  assert.ok(urgent.ok && urgent.data.undo);
  const data = await exportData(x.a);
  assert.deepEqual(data.tasks.map(task => task.categoryId), [categoryId, categoryId]);
  assert.ok((await x.undoUrgent(urgent.data.undo)).ok);
  assert.equal((await exportData(x.a)).tasks[0].categoryId, categoryId);
});

test("weekly time per category counts done and total once, by Vietnam week", async t => {
  const { a, b } = await setup(t);
  const { vietnamInstant } = await import("./schedule.ts");
  const [work, side, learn, home] = await getCategories(a);
  // Week of Monday 2027-01-04; now is Wednesday 10:00 in Vietnam.
  const now = vietnamInstant("2027-01-06", 600);
  const task = (categoryId: string | null, durationMinutes: number, rest: Partial<typeof tasks.$inferInsert>) =>
    ({ userId: a, title: "x", categoryId, durationMinutes: durationMinutes * 15, ...rest });
  await db.insert(tasks).values([
    task(work.id, 1, { plannedDate: "2027-01-07" }),
    task(work.id, 2, { plannedDate: "2027-01-10", startTime: "09:00", travelMinutes: 600 }),
    task(work.id, 4, { completedAt: vietnamInstant("2027-01-05", 60) }),
    task(work.id, 8, { plannedDate: "2026-12-30", startTime: "09:00", completedAt: vietnamInstant("2027-01-04", 0) }),
    task(work.id, 16, { plannedDate: "2027-01-04", completedAt: vietnamInstant("2027-01-04", -1) }),
    task(work.id, 32, { plannedDate: "2027-01-11" }),
    task(work.id, 64, { plannedDate: "2027-01-07", deletedAt: now }),
    task(null, 5, { plannedDate: "2027-01-10", completedAt: vietnamInstant("2027-01-05", 0) }),
    { ...task(work.id, 32, { plannedDate: "2027-01-07" }), userId: b, categoryId: null },
  ]);
  const event = { userId: a, title: "x", travelMinutes: 30 };
  const [weekly] = await db.insert(events).values([
    { ...event, categoryId: side.id, date: "2026-12-28", startTime: "09:00", durationMinutes: 100, repeatsWeekly: true },
    { ...event, categoryId: learn.id, date: "2027-01-06", startTime: "09:30", durationMinutes: 60 },
    { ...event, categoryId: home.id, date: "2027-01-04", startTime: "09:00", durationMinutes: 50 },
    { ...event, categoryId: home.id, date: "2027-01-10", startTime: "23:00", durationMinutes: 59 },
    { ...event, categoryId: home.id, date: "2027-01-11", startTime: "00:00", durationMinutes: 500 },
    { ...event, categoryId: home.id, date: "2027-01-03", startTime: "23:00", durationMinutes: 500 },
  ]).returning({ id: events.id });
  const byId = async () => Object.fromEntries((await getOverview(a, now)).week.minutesByCategory
    .map(row => [row.categoryId ?? "none", [row.doneMinutes, row.totalMinutes]]));
  const expected = { [work.id]: [180, 225], [side.id]: [100, 100], [learn.id]: [0, 60], [home.id]: [50, 109], none: [75, 75] };
  assert.deepEqual(await byId(), expected);
  assert.equal((await getOverview(a, now)).week.doneTasks, 3);
  await db.insert(eventCancellations).values({ eventId: weekly.id, date: "2027-01-04" });
  const after = { ...expected };
  delete after[side.id];
  assert.deepEqual(await byId(), after);

  const rows = [1, 2, 3, 4, 5, 6, 7].map(n => ({ categoryId: String(n), doneMinutes: n, totalMinutes: n * 10 }));
  const top = topCategories([{ categoryId: null, doneMinutes: 1, totalMinutes: 1 }, { categoryId: "empty", doneMinutes: 0, totalMinutes: 0 }, ...rows]);
  assert.deepEqual(top.map(row => row.categoryId), ["7", "6", "5", "4", "3", "other", null]);
  assert.deepEqual(top[5], { categoryId: "other", doneMinutes: 3, totalMinutes: 30 });
});

test("Sunday overview includes course estimates and separates only video time", async t => {
  const { a } = await setup(t);
  const [{ id: projectId }] = await db.insert(projects).values({ userId: a, name: "Gin", course: true, position: 1 }).returning();
  const task = { userId: a, title: "x", plannedDate: "2026-12-28" };
  await db.insert(tasks).values([
    { ...task, projectId, videoSeconds: 1004 },
    { ...task, projectId, durationMinutes: 15, startTime: "09:00" },
    { ...task, durationMinutes: 30 },
    task,
    { ...task, plannedDate: "2026-12-29", projectId, videoSeconds: 61 },
  ]);
  const { load } = await getOverview(a, new Date("2026-12-27T03:00:00Z"));
  assert.deepEqual(load[1], { date: "2026-12-28", taskCount: 4, minutes: 45, videoSeconds: 1004 });
  assert.deepEqual(load[2], { date: "2026-12-29", taskCount: 1, minutes: 0, videoSeconds: 61 });
});

test("a lesson estimate controls the schedule independently of video duration", async t => {
  const { a, updateTask } = await setup(t);
  const [{ id: projectId }] = await db.insert(projects).values({ userId: a, name: "Gin", course: true, position: 1 }).returning();
  const [{ id }] = await db.insert(tasks).values({
    userId: a, projectId, title: "Lesson", plannedDate: "2026-12-28", startTime: "09:00",
    videoSeconds: 2211, durationMinutes: 30,
  }).returning();
  const overview = () => getOverview(a, new Date("2026-12-28T01:00:00Z"));
  assert(!(await updateTask(id, form({ durationMinutes: "17" }))).ok);
  assert((await updateTask(id, form({ durationMinutes: "45" }))).ok);
  const data = await overview();
  assert.equal(data.load[0].minutes, 45);
  assert.equal(data.week.minutesByCategory[0].totalMinutes, 45);
  assert.equal(data.load[0].videoSeconds, 2211);
  assert.equal((await getRange(a, data.today, data.today))[0].endTime, "09:45");
  assert(!(await updateTask(id, form({ durationMinutes: "" }))).ok);
  assert((await updateTask(id, form({ startTime: "", durationMinutes: "" }))).ok);
  assert.equal((await overview()).load[0].minutes, 0);
});

test("overview excludes ended appointments and caps the next seven days", async t => {
  const { a, b } = await setup(t);
  const date = "2027-01-04";
  await db.insert(events).values([
    { userId: a, title: "x", date, startTime: "08:00" },
    { userId: b, title: "x", date, startTime: "10:00" },
    ...Array.from({ length: 11 }, (_, i) => ({
      userId: a, title: "x", date, startTime: String(10 + i) + ":00",
    })),
  ]);
  await db.insert(tasks).values([
    { userId: a, title: "x", plannedDate: date },
    { userId: a, title: "x", plannedDate: date, startTime: "10:30", durationMinutes: 15 },
  ]);
  const data = await getOverview(a, new Date("2027-01-04T02:00:00Z"));
  assert.equal(data.upcoming.length, 10);
  assert.equal(data.upcoming[0].startTime, "10:00");
  assert.equal(data.next?.startTime, "10:00");
  assert.equal(data.openToday, 2);
  assert.equal(data.overlapsToday, 2);
  assert.equal(data.load.length, 7);
  assert.equal(data.load[0].taskCount, 2);
  assert.equal(data.load[0].minutes, 735);
});

test("calendar matches every day of a generated January across Vietnam midnight", async t => {
  const { addDays, vietnamInstant } = await import("./schedule.ts");
  const { localDate } = await import("./tasks.ts");
  const { a, b } = await setup(t);
  const dates = Array.from({ length: 31 }, (_, i) => addDays("2027-01-01", i));
  const base = { userId: a, title: "x" };
  const timed = { ...base, startTime: "09:00", durationMinutes: 30, travelMinutes: 10 };
  await db.insert(tasks).values(dates.flatMap(date => [
    { ...base, plannedDate: date },
    { ...timed, plannedDate: date },
    { ...timed, plannedDate: date, completedAt: vietnamInstant(date, 1439) },
    { ...timed, plannedDate: addDays(date, -1), completedAt: vietnamInstant(date, 0) },
    { ...base, completedAt: vietnamInstant(date, 1) },
  ]));
  const outside = { ...timed, plannedDate: dates[30], completedAt: vietnamInstant("2027-02-01", 0) };
  await db.insert(tasks).values([
    outside,
    { ...outside, completedAt: vietnamInstant(dates[0], 0), userId: b },
    { ...outside, completedAt: vietnamInstant(dates[0], 0), deletedAt: new Date() },
  ]);
  await db.insert(events).values({ ...base, date: dates[0], startTime: "12:00", repeatsWeekly: true });
  const rows = await getRange(a, dates[0], dates[30]);
  const counts = await getMonthCounts(a, "2027-01");
  for (const date of dates) {
    const day = await getDay(a, date, vietnamInstant("2027-02-01", 0));
    // The day view also keeps tasks finished on another day; the calendar shows them once, on the completion day.
    const doneToday = (task: { completedAt: Date | null }) => localDate(task.completedAt!) === date;
    const expected = [
      ...day.timed.filter(item => !item.done || (item.kind === "task" && doneToday(item.task))).map(item => [item.id, item.startTime, item.done]),
      ...day.untimed.map(task => [task.id, null, false]),
      ...day.completed.filter(doneToday).map(task => [task.id, null, true]),
    ];
    const actual = rows.filter(row => row.date === date);
    assert.deepEqual(actual.map(row => [row.id, row.startTime, row.done]).sort(), expected.sort(), date);
    assert.equal(counts[date], actual.filter(row => !row.done).length);
  }
});

test("off-day completions retain edit data without occupying overview slots", async t => {
  const { a } = await setup(t);
  const now = new Date("2027-01-03T17:00:00Z");
  const task = { userId: a, title: "x", completedAt: now, durationMinutes: 30, travelMinutes: 10, startTime: "23:45" };
  await db.insert(tasks).values([
    { ...task, plannedDate: "2027-01-05" },
    { ...task, plannedDate: "2027-01-04" },
  ]);
  const overview = await getOverview(a, now);
  assert.equal(overview.doneToday, 2);
  assert.equal(overview.load[0].minutes, 40);
  assert.equal(overview.load[1].minutes, 0);
  assert.deepEqual(overview.week.minutesByCategory, [{ categoryId: null, doneMinutes: 60, totalMinutes: 60 }]);
  const rows = await getRange(a, "2027-01-04", "2027-01-04");
  const moved = rows.find(row => !row.startTime);
  assert.ok(moved?.kind === "task" && moved.done);
  assert.equal(moved.task.startTime, "23:45");
  assert.equal(moved.task.plannedDate, "2027-01-05");
  assert.equal(moved.endTime, null);
  assert.equal(moved.leaveTime, null);
  assert.ok(!moved.endsNextDay && !moved.leavesPreviousDay);
});

test("addCategory returns the saved category and retries the same client id once", async t => {
  const x = await setup(t);
  const id = crypto.randomUUID();
  const input = form({ id, name: "  Inline category  ", color: "yellow" });
  const [first, retry] = await Promise.all([x.addCategory(input), x.addCategory(input)]);
  assert.ok(first.ok && retry.ok);
  assert.deepEqual(first.data.category, { id, name: "Inline category", color: "yellow", position: 4 });
  assert.deepEqual(retry.data.category, first.data.category);
  assert.equal((await getCategories(x.a)).filter(row => row.id === id).length, 1);
  const noId = await x.addCategory(form({ name: "Without client id", color: "slate" }));
  assert.ok(noId.ok);
  assert.deepEqual(noId.data.category, (await getCategories(x.a)).find(row => row.name === "Without client id"));
});

test("addCategory rejects a foreign id, malformed id and a duplicate name without data", async t => {
  const x = await setup(t);
  const [foreign] = await getCategories(x.b);
  for (const input of [
    { id: foreign.id, name: "Private name", color: "blue" },
    { id: "invalid", name: "Invalid id", color: "blue" },
    { id: crypto.randomUUID(), name: " work ", color: "blue" },
  ]) {
    const result = await x.addCategory(form(input));
    assert.equal(result.ok, false);
    assert.equal("data" in result, false);
  }
  assert.equal((await getCategories(x.a)).length, 4);
  assert.deepEqual((await getCategories(x.b))[0], foreign);
});

test("addCategory retries an existing id at the limit and rejects a new id", async t => {
  const x = await setup(t);
  const id = crypto.randomUUID();
  const original = await x.addCategory(form({ id, name: "First", color: "pink" }));
  assert.ok(original.ok);
  for (let i = 0; i < 15; i++) {
    assert.ok((await x.addCategory(form({ name: `Limit ${i}`, color: "teal" }))).ok);
  }
  const retry = await x.addCategory(form({ id, name: "Changed after response was lost", color: "red" }));
  assert.ok(retry.ok);
  assert.deepEqual(retry.data.category, original.data.category);
  const blocked = await x.addCategory(form({ id: crypto.randomUUID(), name: "Beyond limit", color: "blue" }));
  assert.equal(blocked.ok, false);
  assert.equal("data" in blocked, false);
  assert.equal((await getCategories(x.a)).length, 20);
});

test("selected week counts calendar tasks once and leaves the next seven days unchanged", async t => {
  const {a,b} = await setup(t);
  const now = new Date("2027-01-04T02:00:00Z");
  const task = { userId: a, title: "x", plannedDate: "2026-12-28" };
  await db.insert(tasks).values([
    { ...task, completedAt: new Date("2027-01-03T16:59:59Z") },
    { ...task, completedAt: new Date("2027-01-03T17:00:00Z") },
    { ...task, plannedDate: "2027-01-03", durationMinutes: null },
    { ...task, deletedAt: now }, { ...task, userId: b },
  ]);
  await db.insert(events).values({ userId: a, title: "Meeting", date: "2026-12-31", startTime: "10:00" });
  const current = await getOverview(a, now);
  const previous = await getOverview(a, now, "2027-01-03");
  assert.equal(previous.week.from, "2026-12-28");
  assert.equal(previous.week.to, "2027-01-03");
  assert.equal(previous.week.totalTasks, 2);
  assert.equal(previous.week.doneTasks, 1);
  assert.equal(current.week.totalTasks, 1);
  assert.deepEqual(previous.load, current.load);
  assert.equal((await getOverview(a, now, "2025-01-01")).week.totalTasks, 0);
  assert.deepEqual((await getOverview(a, now, "invalid")).week, current.week);
});

test("weekly carry and delays count distinct unfinished moves, respect undo and keep completed moves", async t => {
  const { a, b } = await setup(t);
  const now = new Date("2025-01-01T02:00:00Z");
  const base = { userId: a, plannedDate: "2024-12-29", title: "x" };
  const [one, two, foreign, done, inbox, skipped, future] = await db.insert(tasks).values([
    base, { ...base, plannedDate: "2024-12-30" }, { ...base, userId: b }, { ...base, completedAt: now },
    { ...base, plannedDate: null }, { ...base, plannedDate: "2024-12-22" }, { ...base, plannedDate: "2099-01-05" },
  ]).returning({ id: tasks.id });
  const move = (id: string, plannedDate: string) => db.update(tasks).set({ plannedDate }).where(eq(tasks.id, id));
  const counts = async (date = "2025-01-01") => {
    const { carried, delayed } = (await getOverview(a, now, date)).week;
    return [carried, delayed];
  };
  for (const task of [one, foreign, done, inbox, skipped]) await move(task.id, "2024-12-30");
  assert.deepEqual(await counts(), [1, 0]);
  await move(one.id, "2024-12-31");
  await move(one.id, "2025-01-01");
  await move(two.id, "2025-01-02");
  assert.deepEqual(await counts(), [1, 2]);
  await move(two.id, "2024-12-30");
  await db.update(tasks).set({ completedAt: now }).where(eq(tasks.id, one.id));
  assert.deepEqual(await counts(), [1, 1]);
  await move(future.id, "2099-01-06");
  assert.deepEqual(await counts("2099-01-06"), [0, 0]);
  await db.update(tasks).set({ deletedAt: now }).where(eq(tasks.id, one.id));
  assert.deepEqual(await counts(), [0, 0]);
  await move(two.id, "2025-01-06");
  assert.deepEqual(await counts("2025-01-06"), [1, 0]);
  await move(two.id, "2024-12-30");
  assert.deepEqual(await counts("2025-01-06"), [0, 0]);
});

test("delay details group moves by original day and keep moved-out tasks in the rate", async t => {
  const { a } = await setup(t);
  const now = new Date("2025-01-06T02:00:00Z");
  const base = { userId: a, title: "x", plannedDate: "2024-12-30" };
  const [one, two, late] = await db.insert(tasks).values([
    { ...base, plannedDate: "2024-12-29" }, base, base,
  ]).returning({ id: tasks.id });
  const move = (id: string, plannedDate: string) => db.update(tasks).set({ plannedDate }).where(eq(tasks.id, id));
  await move(one.id, "2024-12-30");
  await move(one.id, "2024-12-31");
  await move(one.id, "2025-01-03");
  await move(one.id, "2025-01-06");
  await move(two.id, "2025-01-01");
  await db.update(tasks).set({ completedAt: new Date("2025-01-01T02:00:00Z") }).where(eq(tasks.id, two.id));
  const { week } = await getOverview(a, now, "2024-12-30");
  assert.deepEqual([week.carried, week.forwarded, week.delayed, week.occurrences, week.base], [1, 1, 2, 4, 3]);
  assert.deepEqual(week.previous, { delayed: 1, occurrences: 1 });
  assert.deepEqual(week.days.map(day => day.count), [2, 1, 0, 0, 1, 0, 0]);
  assert.deepEqual(week.ranked.map(row => [row.id, row.history.length]), [[one.id, 3], [two.id, 1]]);
  assert.deepEqual(week.overdue.map(row => row.id), [late.id]);
});

test("returning a task to today cancels the postponement and its weekly history", async t => {
  const { a } = await setup(t);
  const now = new Date("2025-01-01T03:00:00Z");
  const today = "2025-01-01";
  const [task] = await db.insert(tasks).values({ userId: a, title: "x", plannedDate: today }).returning({ id: tasks.id });
  const move = (plannedDate: string) => db.update(tasks).set({ plannedDate }).where(eq(tasks.id, task.id));
  const before = (await getOverview(a, now)).week;
  for (const date of ["2025-01-02", "2025-01-06"]) {
    await move(date);
    assert.equal((await getOverview(a, now)).week.occurrences, 1);
    await move(today);
    assert.deepEqual((await getOverview(a, now)).week, before);
  }
});
