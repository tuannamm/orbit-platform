import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { projects, projectStages, tasks, user } from "../db/schema.ts";
import type { ActionResult } from "./tasks.ts";
import { vietnamInstant } from "./schedule.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { createProjectActions, getCalendarTasks, getCalendarTask, getProject, getProjects } = await import("./projects.ts");
const { createActions, getDay } = await import("./day.ts");
const { createReviewActions, getPlanning, getReview } = await import("./review.ts");
const { createDefaultCategories, createCategoryActions, getCategories } = await import("./categories.ts");
const { createClearDataActions } = await import("./clear-data.ts");
const { getOverview } = await import("./overview.ts");
const { getRange } = await import("./calendar.ts");
const { exportData } = await import("./export.ts");
after(() => db.$client.end());

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function data<T>(result: ActionResult<T>): T {
  assert(result.ok && "data" in result, JSON.stringify(result));
  return result.data;
}

const today = "2026-12-20";
const at = vietnamInstant(today, 600);

async function setup(t: TestContext) {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a, b].map(id => ({ id, name: id, email: id + "@example.test" })));
  t.after(() => db.delete(user).where(inArray(user.id, [a, b])));
  await createDefaultCategories(a);
  const [category, other] = await getCategories(a);
  let time = at;
  const deps = { getUser: async () => ({ id: a }), revalidate() {}, now: () => time };
  const actions = { ...createProjectActions(deps), ...createActions(deps), ...createReviewActions(deps),
    ...createCategoryActions(deps), ...createClearDataActions(deps) };
  const project = data(await actions.addProject(form({ name: "Orbit", categoryId: category.id }))).project;
  const stage = data(await actions.addStage(project.id, "First")).stage;
  async function add(fields: Record<string, string> = {}) {
    const id = crypto.randomUUID();
    assert((await actions.addTask(form({ id, title: "Item", durationMinutes: "30", projectId: project.id, stageId: stage.id, ...fields }))).ok);
    return id;
  }
  async function read(id: string) {
    return (await db.select().from(tasks).where(eq(tasks.id, id)))[0];
  }
  return { ...actions, a, b, category, other, id: project.id, stage: stage.id, add, read,
    setTime(value: Date) { time = value; } };
}

test("project ownership, category validation, limits and database constraints", async t => {
  const x = await setup(t);
  const second = data(await x.addProject(form({ name: "Second" }))).project;
  const foreign = createProjectActions({ getUser: async () => ({ id: x.b }), revalidate() {} });
  assert.equal(await getProject(x.b, x.id), null);
  assert.deepEqual(await getProjects(x.b), []);
  assert(!(await foreign.deleteProject(x.id)).ok);
  assert(!(await foreign.addStage(x.id, "Bad")).ok);
  assert(!(await foreign.addProject(form({ name: "Bad", categoryId: x.category.id }))).ok);
  const invalid: Record<string, string>[] = [{ name: " " }, { name: "a".repeat(81) }, { name: "Valid", goal: "a".repeat(301) },
    { name: "Valid", dueDate: "2026-02-30" }];
  for (const fields of invalid) assert(!(await x.addProject(form(fields))).ok);
  assert(!(await x.addStage(x.id, "a".repeat(81))).ok);
  assert(!(await x.addTask(form({ title: "Bad", projectId: second.id, stageId: x.stage }))).ok);
  for (const [userId, projectId] of [[x.b, x.id], [x.a, second.id], [x.a, null]] as const) {
    await assert.rejects(db.insert(tasks).values({ userId, projectId, stageId: x.stage, title: "Bad" }),
      (error: Error) => error.cause instanceof Error && "code" in error.cause && error.cause.code === "23503");
  }
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => x.addStage(x.id, String(i))));
  assert.equal(results.filter(r => r.ok).length, 19);
  assert.equal((await getProject(x.a, x.id))?.stages.length, 20);
});

test("stage and task order, unstaged last, progress excludes deleted tasks, hard delete unlinks", async t => {
  const x = await setup(t);
  const last = await x.add({ stageId: "" });
  const first = await x.add(), second = await x.add();
  const stage = data(await x.addStage(x.id, "Second")).stage;
  const third = await x.add({ stageId: stage.id });
  const detail = () => getProject(x.a, x.id);
  assert.equal((await detail())?.nextTask?.id, first);
  assert((await x.moveProjectTask(x.id, second, x.stage, 0)).ok);
  assert.equal((await getProjects(x.a))[0].nextTask?.id, second);
  assert((await x.renameStage(x.id, stage.id, "Renamed")).ok);
  assert((await x.moveStage(x.id, stage.id, "up")).ok);
  assert.equal((await detail())?.stages[0].name, "Renamed");
  assert.equal((await detail())?.nextTask?.id, third);
  assert((await x.moveProjectTask(x.id, first, stage.id, 0)).ok);
  assert((await x.setTaskDone(first, true)).ok);
  assert((await x.deleteTask(second)).ok);
  assert.deepEqual((await detail())?.progress, { done: 1, total: 3 });
  assert.deepEqual((await detail())?.stages[0].progress, { done: 1, total: 2 });
  assert((await x.restoreTask(second)).ok);
  assert.equal((await x.read(second)).stageId, x.stage);
  assert((await x.deleteStage(x.id, stage.id)).ok);
  assert.equal((await x.read(third)).stageId, null);
  assert.equal((await x.read(third)).projectId, x.id);
  assert.equal((await detail())?.nextTask?.id, second);
  assert((await detail())?.unstaged.some(task => task.id === last));
  await db.delete(projects).where(eq(projects.id, x.id));
  assert.equal((await x.read(second)).stageId, null);
  assert.equal((await x.read(second)).projectId, null);
});

test("finish and delete choices preserve fields, skip later edits and reject stale project undo", async t => {
  const x = await setup(t);
  const item = await x.add({ plannedDate: today, dueDate: today, startTime: "11:00", durationMinutes: "30" });
  const edited = await x.add(), removed = await x.add(), done = await x.add();
  assert((await x.setTaskDone(done, true)).ok);
  for (const close of [x.finishProject, x.deleteProject]) {
    assert.deepEqual(await close(x.id), { ok: false, code: "invalid", error: "projectOpenTasks", params: { count: 3 } });
  }
  const finish = data(await x.finishProject(x.id, "detach"));
  const row = await x.read(item);
  assert.deepEqual([row.projectId, row.stageId, row.categoryId, row.plannedDate, row.dueDate, row.startTime],
    [null, null, x.category.id, today, today, "11:00:00"]);
  assert.equal((await getPlanning(x.a, at)).inbox.length, 2);
  assert((await x.updateTask(edited, form({ title: "changed" }))).ok);
  assert((await x.deleteTask(removed)).ok);
  assert((await x.setTaskDone(done, false)).ok);
  assert.equal((await getProject(x.a, x.id))?.status, "done");
  assert.deepEqual(data(await x.restoreProject(finish.undo)), { skipped: 2 });
  assert.equal((await x.read(item)).stageId, x.stage);
  assert.equal((await x.read(edited)).projectId, null);
  assert((await x.read(removed)).deletedAt);
  assert((await x.setTaskDone(done, true)).ok);
  const deleted = data(await x.deleteProject(x.id, "delete"));
  assert.equal(await getProject(x.a, x.id), null);
  assert((await x.read(item)).deletedAt);
  assert.equal((await x.read(done)).projectId, x.id);
  assert.equal((await getDay(x.a, today, at)).completed[0].projectName, null);
  assert.deepEqual(data(await x.restoreProject(deleted.undo)), { skipped: 0 });
  assert.equal((await getDay(x.a, today, at)).completed[0].projectName, "Orbit");
  const again = data(await x.finishProject(x.id, "delete"));
  assert((await x.updateProject(x.id, form({ name: "Changed" }))).ok);
  assert.deepEqual(await x.restoreProject(again.undo), { ok: false, code: "invalid", error: "undoStale" });
  assert((await x.reopenProject(x.id)).ok);
});

test("quiet starts at midnight Vietnam time seven days after creation, resume, completion or plan", async t => {
  const x = await setup(t);
  const quiet = async (date: string, minutes = 0) =>
    (await getOverview(x.a, vietnamInstant(date, minutes))).attention.quietProjects.length;
  assert.equal(await quiet("2026-12-26", 1439), 0);
  assert.equal(await quiet("2026-12-27"), 1);
  assert((await x.pauseProject(x.id)).ok);
  assert.equal(await quiet("2026-12-28"), 0);
  x.setTime(vietnamInstant("2026-12-28", 0));
  assert((await x.reopenProject(x.id)).ok);
  assert.equal(await quiet("2027-01-03"), 0);
  assert.equal(await quiet("2027-01-04"), 1);
  const id = await x.add({ plannedDate: "2027-01-06" });
  assert.equal(await quiet("2027-01-04"), 0);
  assert.equal(await quiet("2027-01-12"), 0);
  assert.equal(await quiet("2027-01-13"), 1);
  x.setTime(vietnamInstant("2027-01-14", 0));
  assert((await x.setTaskDone(id, true)).ok);
  assert.equal(await quiet("2027-01-20"), 0);
  assert.equal(await quiet("2027-01-21"), 1);
  assert((await x.deleteTask(id)).ok);
  assert.equal(await quiet("2027-01-20"), 1);
  assert((await x.finishProject(x.id)).ok);
  assert.equal(await quiet("2027-02-01"), 0);
});

test("review separates five active suggestions from Inbox and step one, including due dates", async t => {
  const x = await setup(t);
  const due = await x.add({ dueDate: today });
  const first = await x.add();
  await x.add();
  await db.update(tasks).set({ createdAt: new Date(0) }).where(eq(tasks.userId, x.a));
  for (let i = 0; i < 7; i++) {
    const project = data(await x.addProject(form({ name: String(i) }))).project;
    await x.add({ projectId: project.id, stageId: "" });
    if (!i) assert((await x.pauseProject(project.id)).ok);
  }
  assert.deepEqual((await getReview(x.a, at)).tasks.map(row => row.id), [due]);
  const planning = await getPlanning(x.a, at);
  assert.deepEqual(planning.inbox, []);
  assert.equal(planning.projectTasks[0].id, first);
  assert.deepEqual(planning.projectTasks.map(row => row.projectName), ["Orbit", "1", "2", "3", "4"]);
  assert.equal((await getOverview(x.a, at)).attention.oldInboxCount, 0);
  const decision = data(await x.decideTask(first, { to: "date", date: "2026-12-21" }));
  assert.equal((await x.read(first)).stageId, x.stage);
  assert((await x.undoDecision(decision.undo)).ok);
  assert.equal((await x.read(first)).projectId, x.id);
});

test("calendar, next, urgent, weekly events, category time, export and clear", async t => {
  const x = await setup(t);
  const id = await x.add({ plannedDate: today, startTime: "11:00", durationMinutes: "30", categoryId: x.other.id });
  assert((await x.updateTask(id, form({ title: "Edited" }))).ok);
  assert.equal((await getDay(x.a, today, at)).next?.projectName, "Orbit");
  const overview = await getOverview(x.a, at);
  assert.equal(overview.next?.projectName, "Orbit");
  assert.equal(overview.week.minutesByCategory[0].categoryId, x.other.id);
  const urgent = data(await x.addUrgent({ id: crypto.randomUUID(), title: "Urgent", durationMinutes: 15,
    displaced: [{ id, to: "tomorrow" }] }));
  assert.equal((await x.read(id)).stageId, x.stage);
  assert(urgent.undo && (await x.undoUrgent(urgent.undo)).ok);
  assert((await x.addEvent(form({ title: "Weekly", date: today, startTime: "15:00", durationMinutes: "30", repeatsWeekly: "true" }))).ok);
  const calendar = await getRange(x.a, today, "2026-12-27");
  assert.equal(calendar.filter(row => row.kind === "event").length, 2);
  assert(calendar[0].kind === "task" && calendar[0].task.projectName === "Orbit");
  const file = await exportData(x.a);
  assert.equal(file.formatVersion, 4);
  assert.equal(file.projects[0].id, x.id);
  assert.equal(file.stages[0].id, x.stage);
  assert.equal(file.tasks[0].stageId, x.stage);
  assert.equal((await exportData(x.b)).projects.length, 0);
  const deleted = data(await x.deleteCategory(x.category.id));
  assert.equal((await getProject(x.a, x.id))?.categoryId, null);
  assert((await x.restoreCategory(deleted.undo)).ok);
  assert.equal((await getProject(x.a, x.id))?.categoryId, x.category.id);
  assert((await x.clear()).ok);
  assert.deepEqual(await getProjects(x.a), []);
  assert.deepEqual(await db.select().from(projectStages).where(eq(projectStages.projectId, x.id)), []);
});

test("concurrent category saves and clear take the account lock before category locks", { timeout: 10000 }, async t => {
  const x = await setup(t);
  const client = await db.$client.connect();
  try {
    await client.query("begin");
    await client.query('select id from "user" where id=$1 for update', [x.a]);
    const id = crypto.randomUUID();
    const save = x.addTask(form({ id, title: "Race", durationMinutes: "30", categoryId: x.category.id }));
    const clear = x.clear();
    let blocked = false;
    for (let i = 0; i < 100; i++) {
      const result = await client.query(`with recursive blocked(pid) as (
        select pg_backend_pid()
        union select l.pid from pg_locks l join blocked b on b.pid = any(pg_blocking_pids(l.pid))
        where not l.granted
      ) select count(*) from blocked where pid <> pg_backend_pid()`);
      if (Number(result.rows[0].count) === 2) { blocked = true; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert(blocked);
    await client.query("select id from categories where id=$1 for update nowait", [x.category.id]);
    await client.query("commit");
    const [saved, cleared] = await Promise.all([save, clear]);
    assert(cleared.ok);
    assert(saved.ok);
    assert.deepEqual((await getCategories(x.a))[0], x.category);
    // Only a save serialized after the clear can leave a task.
    const remaining = await db.select({ id: tasks.id, categoryId: tasks.categoryId }).from(tasks).where(eq(tasks.userId, x.a));
    if (remaining.length) assert.deepEqual(remaining, [{ id, categoryId: x.category.id }]);
  } finally {
    await client.query("rollback");
    client.release();
  }
});

test("first assignment preserves its own category and rejects foreign and deleted destinations", async t => {
  const x = await setup(t);
  const id = await x.add({ projectId: "", stageId: "", categoryId: x.category.id });
  const second = data(await x.addProject(form({ name: "Second", categoryId: x.other.id }))).project;
  const foreign = createProjectActions({ getUser: async () => ({ id: x.b }), revalidate() {} });
  const destination = data(await foreign.addProject(form({ name: "Foreign" }))).project;
  assert(!(await x.updateTask(id, form({ projectId: destination.id }))).ok);
  assert(!(await x.updateTask(id, form({ projectId: second.id, stageId: x.stage }))).ok);
  assert((await x.updateTask(id, form({ projectId: second.id }))).ok);
  const moved = await x.read(id);
  assert.deepEqual([moved.projectId, moved.stageId, moved.categoryId], [second.id, null, x.category.id]);
  const deleted = data(await x.deleteProject(second.id, "detach"));
  assert(!(await x.updateTask(id, form({ projectId: second.id }))).ok);
  assert(!(await foreign.restoreProject(deleted.undo)).ok);
  assert.equal((await x.read(id)).projectId, null);
  assert((await x.restoreProject(deleted.undo)).ok);
  assert.equal((await x.read(id)).projectId, second.id);
  assert(!(await x.updateTask(id, form({ projectId: "" }))).ok);
  assert(!(await x.updateTask(id, form({ projectId: x.id }))).ok);
  assert.equal((await x.read(id)).projectId, second.id);
  const unclassified = await x.add({ categoryId: "" });
  assert.equal((await x.read(unclassified)).categoryId, null);
  assert((await x.clear()).ok);
  assert.equal((await getProjects(x.b))[0].id, destination.id);
});

test("removing a course task outside the course clears only its schedule", async t => {
  const x = await setup(t);
  const { project } = data(await x.addProject(form({ name: "Course", course: "true" })));
  const id = await x.add({ projectId: project.id, stageId: "", plannedDate: today, startTime: "16:15", notes: "Keep" });
  const before = await x.read(id);
  assert(!(await x.deleteTask(id, x.id)).ok);
  assert((await x.deleteTask(id)).ok);
  const unscheduled = { ...before, plannedDate: null, startTime: null };
  assert.deepEqual(await x.read(id), unscheduled);
  assert((await x.updateTask(id, form({ plannedDate: today, startTime: "16:15" }))).ok);
  assert.deepEqual(await x.read(id), before);
  const { undo } = data(await x.decideTask(id, { to: "drop" }));
  assert.deepEqual(await x.read(id), unscheduled);
  assert((await x.undoDecision(undo)).ok);
  assert.deepEqual(await x.read(id), before);
  assert((await x.deleteTask(id, project.id)).ok);
  assert((await x.read(id)).deletedAt);
  assert((await x.restoreTask(id)).ok);
  assert.deepEqual(await x.read(id), before);
});

test("course tasks ignore deadlines on creation, edits and first assignment while keeping planned dates", async t => {
  const x = await setup(t);
  const { project } = data(await x.addProject(form({ name: "Course", course: "true", dueDate: today })));
  const id = await x.add({ projectId: project.id, stageId: "", dueDate: today, plannedDate: today });
  assert.equal((await x.read(id)).dueDate, null);
  assert((await x.updateTask(id, form({ dueDate: today }))).ok);
  assert.equal((await x.read(id)).dueDate, null);
  const moved = await x.add({ projectId: "", stageId: "", dueDate: today, plannedDate: today });
  assert.equal((await x.read(moved)).dueDate, today);
  assert((await x.updateTask(moved, form({ projectId: project.id }))).ok);
  const row = await x.read(moved);
  assert.equal(row.dueDate, null);
  assert.equal(row.plannedDate, today);
  assert.equal((await getProject(x.a, project.id))?.dueDate, today);
  assert(!(await x.updateTask(moved, form({ projectId: x.id, dueDate: today }))).ok);
  assert.equal((await x.read(moved)).projectId, project.id);
  assert.equal((await x.read(moved)).dueDate, null);
});

test("course imports are atomic and video tasks retain exact seconds through edits", async t => {
  const x = await setup(t);
  const create = (seconds: number) => x.addProject(form({ name: "Videos", course: "true", lessons: JSON.stringify([
    { title: "Intro", chapter: "First", seconds: 320, youtubeId: "abcdefghijk" }, { title: "Practice", chapter: "First", seconds },
  ]) }));
  assert(!(await create(0)).ok);
  assert.equal((await getProjects(x.a)).length, 1);
  const { project } = data(await create(8));
  const detail = await getProject(x.a, project.id);
  assert(detail?.course);
  assert.deepEqual(detail.stages[0].tasks.map(row => [row.title, row.videoSeconds, row.durationMinutes]),
    [["Intro", 320, null], ["Practice", 8, null]]);
  assert.deepEqual(detail.stages[0].tasks.map(row => row.notes), ["https://www.youtube.com/watch?v=abcdefghijk", ""]);
  const id = detail.stages[0].tasks[0].id;
  assert((await x.updateTask(id, form({ notes: "review", plannedDate: today, durationMinutes: "45" }))).ok);
  assert.equal((await x.read(id)).videoSeconds, 320);
  assert(!(await x.updateTask(id, form({ videoDuration: "1:02:03" }))).ok);
  assert.equal((await x.read(id)).durationMinutes, 45);
  assert.equal((await x.read(id)).notes, "review");
  assert(!(await x.addTask(form({ projectId: x.id, title: "Bad", videoDuration: "0:20" }))).ok);
  assert((await x.addTask(form({ projectId: project.id, title: "Extra", videoDuration: "0:20", durationMinutes: "30" }))).ok);
});

test("move down, across stages, and back to unstaged preserves other rows", async t => {
  const x = await setup(t);
  const a = await x.add(), b = await x.add(), c = await x.add();
  const order = async () => (await getProject(x.a, x.id))!.stages[0].tasks.map(task => task.id);
  assert((await x.moveProjectTask(x.id, a, x.stage, 2)).ok);
  assert.deepEqual(await order(), [b, c, a]);
  assert((await x.moveProjectTask(x.id, c, null, 0)).ok);
  assert.deepEqual(await order(), [b, a]);
  assert.equal((await x.read(c)).stageId, null);
  assert((await x.moveProjectTask(x.id, c, x.stage, 1)).ok);
  assert.deepEqual(await order(), [b, c, a]);
});

test("overview tracks video progress, exact remaining time and next lesson in project order", async t => {
  const x = await setup(t);
  const courses = async () => (await getOverview(x.a, at)).courses;
  const { project } = data(await x.addProject(form({ name: "AWS", course: "true", lessons: JSON.stringify([
    { title: "Intro", chapter: "First", seconds: 61 },
    { title: "Setup", chapter: "First", seconds: 29 },
    { title: "Lab", chapter: "Second", seconds: 3601 },
  ]) })));
  assert.deepEqual((await getOverview(x.b, at)).courses, []);
  const detail = (await getProject(x.a, project.id))!;
  const [intro, setupTask] = detail.stages[0].tasks;
  assert.deepEqual(await courses(), [{ id: project.id, name: "AWS", status: "active", total: 3, done: 0,
    totalSeconds: 3691, remainingSeconds: 3691, nextTitle: "Intro" }]);
  assert((await x.moveProjectTask(project.id, setupTask.id, intro.stageId, 0)).ok);
  assert.equal((await courses())[0].nextTitle, "Setup");
  assert((await x.setTaskDone(setupTask.id, true)).ok);
  assert((await x.deleteTask(intro.id, project.id)).ok);
  assert((await x.pauseProject(project.id)).ok);
  assert.deepEqual(await courses(), [{ id: project.id, name: "AWS", status: "paused", total: 2, done: 1,
    totalSeconds: 3630, remainingSeconds: 3601, nextTitle: "Lab" }]);
  assert((await x.deleteProject(project.id, "delete")).ok);
  assert.deepEqual(await courses(), []);
});

test("overview separates regular projects and scheduling preserves task identity and video duration", async t => {
  const x = await setup(t);
  const first = await x.add();
  const next = await x.add({ title: "Next" });
  assert((await x.setTaskDone(first, true)).ok);
  const { project } = data(await x.addProject(form({ name: "Course", course: "true", lessons: JSON.stringify([
    { title: "Lesson", chapter: "Start", seconds: 79 },
  ]) })));
  const lesson = (await getProject(x.a, project.id))!.nextTask!;
  const choices = await getCalendarTasks(x.a, today);
  assert.deepEqual(choices.map(row => row.id).sort(), [next, lesson.id].sort());
  assert.equal(choices.find(row => row.id === lesson.id)?.stage, "Start");
  assert.deepEqual(await getCalendarTasks(x.b, today), []);
  assert.equal((await getCalendarTask(x.a, project.id, lesson.id))?.videoSeconds, 79);
  assert.equal(await getCalendarTask(x.b, project.id, lesson.id), null);
  assert.equal(await getCalendarTask(x.a, x.id, lesson.id), null);
  assert.equal(await getCalendarTask(x.a, x.id, first), null);
  for (const id of [next, lesson.id]) {
    assert((await x.updateTask(id, form({ plannedDate: today, startTime: "09:00", durationMinutes: "45" }))).ok);
    assert((await x.updateTask(id, form({ plannedDate: "2026-12-21" }))).ok);
  }
  const range = await getRange(x.a, today, "2026-12-21");
  assert.deepEqual(range.filter(row => row.date !== today).map(row => row.id).sort(), [next, lesson.id].sort());
  assert.equal((await x.read(lesson.id)).videoSeconds, 79);
  assert.equal((await x.read(next)).stageId, x.stage);
  assert.deepEqual((await getOverview(x.a, at)).projects, [
    { id: x.id, name: "Orbit", status: "active", total: 2, done: 1, nextTitle: "Next" },
  ]);
  assert.deepEqual((await getOverview(x.b, at)).projects, []);
});

test("projects and courses keep separate orders and reject foreign or invalid moves", async t => {
  const x = await setup(t);
  const make = async (name: string, course = "") => data(await x.addProject(form({ name, course }))).project.id;
  const names = async (course: boolean) => (await getProjects(x.a)).filter(p => p.course === course).map(p => p.name);
  const c1 = await make("C1", "true"), b = await make("B");
  await make("C2", "true");
  const c = await make("C"), paused = await make("Paused");
  assert((await x.pauseProject(paused)).ok);
  assert((await x.moveProject(c, 0)).ok);
  assert.deepEqual(await names(false), ["C", "Orbit", "B", "Paused"]);
  assert((await x.moveProject(c, 2)).ok);
  assert.deepEqual(await names(false), ["Orbit", "B", "C", "Paused"]);
  assert((await x.moveProject(c1, 1)).ok);
  assert.deepEqual(await names(true), ["C2", "C1"]);
  assert.deepEqual(await names(false), ["Orbit", "B", "C", "Paused"]);
  for (const position of [-1, 3, 0.5]) assert(!(await x.moveProject(b, position)).ok);
  const foreign = createProjectActions({ getUser: async () => ({ id: x.b }), revalidate() {} });
  assert(!(await foreign.moveProject(b, 0)).ok);
  // Equal positions from older data still end up in the requested order.
  await db.update(projects).set({ position: 0 }).where(eq(projects.userId, x.a));
  assert((await x.moveProject(c, 1)).ok);
  assert.equal((await names(false))[1], "C");
});
