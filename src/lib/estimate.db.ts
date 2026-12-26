import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { events, taskSeries, tasks, user } from "../db/schema.ts";
import { addDays, vietnamInstant } from "./schedule.ts";
import { seriesHorizon } from "./series-plan.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) {
  throw Error("Local TEST_DATABASE_URL required");
}
process.env.DATABASE_URL = url;

const { db } = await import("../db/index.ts");
const { createActions, getDay } = await import("./day.ts");
const { createReviewActions } = await import("./review.ts");
const { createProjectActions } = await import("./projects.ts");
const { createSeriesActions, extendSeriesForUser } = await import("./series.ts");
const { createClearDataActions } = await import("./clear-data.ts");

after(() => db.$client.end());

const today = "2026-12-26";
const now = vietnamInstant(today, 10 * 60);

function form(entries: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
}

function unwrap<T>(result: { ok: true; data: T } | { ok: false; code: string; error: string }): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

async function setup(t: TestContext) {
  const a = crypto.randomUUID();
  await db.insert(user).values({ id: a, name: "Estimate User", email: `${a}@estimate.test` });
  t.after(() => db.delete(user).where(inArray(user.id, [a])));
  const deps = { getUser: async () => ({ id: a }), revalidate() {}, now: () => now };
  return {
    a,
    ...createActions(deps),
    ...createReviewActions(deps),
    ...createProjectActions(deps),
    ...createSeriesActions(deps),
    ...createClearDataActions(deps),
    async readTask(id: string) {
      return (await db.select().from(tasks).where(eq(tasks.id, id)))[0];
    },
  };
}

test("task creation paths enforce 15..720 in 15-min steps while appointments keep free minutes", async (t) => {
  const x = await setup(t);
  const project = unwrap(await x.addProject(form({ name: "Estimate Project" }))).project;
  const stage = unwrap(await x.addStage(project.id, "Main")).stage;

  // Missing estimate (e.g. open page from prior release) returns a readable estimateRequired error.
  for (const fields of [
    { title: "Quick" },
    { title: "Project", projectId: project.id, stageId: stage.id },
    { title: "Urgent later", urgent: "true" },
    { title: "Series", plannedDate: today, repeatsWeekly: "true" },
  ] as Record<string, string>[]) {
    assert.deepEqual(await x.addTask(form(fields)), {
      ok: false,
      code: "invalid",
      error: "estimateRequired",
    });
  }

  for (const [bad, key] of [
    ["", "estimateRequired"],
    ["abc", "estimateInvalid"],
    ["1.5", "estimateInvalid"],
    ["0", "estimateRange"],
    ["14", "estimateRange"],
    ["721", "estimateRange"],
    ["735", "estimateRange"],
    ["1440", "estimateRange"],
    ["16", "estimateStep"],
    ["20", "estimateStep"],
    ["25", "estimateStep"],
  ] as const) {
    assert.deepEqual(await x.addTask(form({ title: "Bad", durationMinutes: bad })), {
      ok: false,
      code: "invalid",
      error: key,
    });
  }

  for (const [badNum, key] of [
    [0, "estimateRange"],
    [10, "estimateRange"],
    [25, "estimateStep"],
    [735, "estimateRange"],
    [1.5, "estimateInvalid"],
  ] as const) {
    assert.deepEqual(await x.previewUrgent(badNum), { ok: false, code: "invalid", error: key });
    assert.deepEqual(
      await x.addUrgent({ id: crypto.randomUUID(), title: "Bad urgent", durationMinutes: badNum, displaced: [] }),
      { ok: false, code: "invalid", error: key },
    );
  }

  // Valid boundary values succeed across every creation path.
  assert.equal((await x.addTask(form({ title: "Min", durationMinutes: "15" }))).ok, true);
  assert.equal((await x.addTask(form({ title: "Max", durationMinutes: "720", projectId: project.id, stageId: stage.id }))).ok, true);
  assert.equal((await x.addTask(form({ title: "Later", urgent: "true", durationMinutes: "45" }))).ok, true);
  assert.equal((await x.addTask(form({ title: "Weekly", plannedDate: today, repeatsWeekly: "true", durationMinutes: "90" }))).ok, true);
  assert.equal((await x.previewUrgent(15)).ok, true);
  assert.equal(
    (await x.addUrgent({ id: crypto.randomUUID(), title: "Now", durationMinutes: 720, displaced: [] })).ok,
    true,
  );

  // Appointments keep free minutes on create and update.
  const eventId = crypto.randomUUID();
  assert.equal(
    (await x.addEvent(form({ id: eventId, title: "Call", date: today, startTime: "11:00", durationMinutes: "10" }))).ok,
    true,
  );
  assert.equal((await x.updateEvent(eventId, form({ durationMinutes: "25" }))).ok, true);
  assert.equal((await x.updateEvent(eventId, form({ durationMinutes: "900" }))).ok, true);
  const [ev] = await db.select().from(events).where(eq(events.id, eventId));
  assert.equal(ev.durationMinutes, 900);
});

test("legacy tasks without an estimate support non-editor actions while requiring an estimate on edit", async (t) => {
  const x = await setup(t);
  const project = unwrap(await x.addProject(form({ name: "Legacy Project" }))).project;
  const stage = unwrap(await x.addStage(project.id, "Stage 1")).stage;

  const [legacy] = await db.insert(tasks).values({
    userId: x.a,
    title: "Legacy no estimate",
    plannedDate: today,
    projectId: project.id,
    stageId: stage.id,
    durationMinutes: null,
  }).returning();

  // Ordinary edits fail without inventing a value.
  for (const patch of [
    { notes: "edited" },
    { title: "renamed" },
    { durationMinutes: "" },
    { plannedDate: addDays(today, 1) },
    { repeatsWeekly: "true", plannedDate: today },
  ] as Record<string, string>[]) {
    assert.deepEqual(await x.updateTask(legacy.id, form(patch)), {
      ok: false,
      code: "invalid",
      error: "estimateRequired",
    });
  }
  assert.equal((await x.readTask(legacy.id)).durationMinutes, null);

  // Tick/untick, planToday, moveProjectTask, delete/restore, matrix sort/unsort, review decide/undo, urgent displace/undo, project finish/restore all work.
  assert.equal((await x.setTaskDone(legacy.id, true)).ok, true);
  assert.equal((await x.setTaskDone(legacy.id, false)).ok, true);
  assert.equal((await x.planToday(legacy.id)).ok, true);
  assert.equal((await x.moveProjectTask(project.id, legacy.id, null, 0)).ok, true);
  assert.equal((await x.deleteTask(legacy.id)).ok, true);
  assert.equal((await x.restoreTask(legacy.id)).ok, true);
  assert.equal((await x.updateTask(legacy.id, form({ important: "true" }))).ok, true);
  assert.equal((await x.readTask(legacy.id)).important, true);
  assert.equal((await x.readTask(legacy.id)).durationMinutes, null);
  assert.equal((await x.updateTask(legacy.id, form({ important: "" }))).ok, true);
  assert.equal((await x.readTask(legacy.id)).important, null);
  assert.equal((await x.readTask(legacy.id)).durationMinutes, null);

  const decided = unwrap(await x.decideTask(legacy.id, { to: "date", date: addDays(today, 1) }));
  assert.equal((await x.undoDecision(decided.undo)).ok, true);

  const urgent = unwrap(await x.addUrgent({
    id: crypto.randomUUID(),
    title: "Displacer",
    durationMinutes: 30,
    displaced: [{ id: legacy.id, to: "tomorrow" }],
  }));
  assert(urgent.undo);
  assert.equal((await x.undoUrgent(urgent.undo)).ok, true);

  const finished = unwrap(await x.finishProject(project.id, "detach"));
  assert.equal((await x.restoreProject(finished.undo)).ok, true);
  assert.equal((await x.readTask(legacy.id)).durationMinutes, null);

  // Supplying a valid estimate saves both the estimate and edited fields.
  assert.equal((await x.updateTask(legacy.id, form({ notes: "Now estimated", durationMinutes: "45" }))).ok, true);
  const updated = await x.readTask(legacy.id);
  assert.equal(updated.notes, "Now estimated");
  assert.equal(updated.durationMinutes, 45);
});

test("legacy tasks with odd estimates preserve stored values until explicitly changed", async (t) => {
  const x = await setup(t);
  const [odd25, odd900] = await db.insert(tasks).values([
    { userId: x.a, title: "Odd 25", plannedDate: today, durationMinutes: 25 },
    { userId: x.a, title: "Odd 900", plannedDate: today, durationMinutes: 900 },
  ]).returning();

  // Editing unrelated fields or resending unchanged stored value preserves it.
  assert.equal((await x.updateTask(odd25.id, form({ notes: "keep 25" }))).ok, true);
  assert.equal((await x.readTask(odd25.id)).durationMinutes, 25);
  assert.equal(
    (await x.updateTask(odd25.id, form({ plannedDate: today, startTime: "14:00", durationMinutes: "25" }))).ok,
    true,
  );
  assert.equal((await x.readTask(odd25.id)).durationMinutes, 25);

  assert.equal((await x.updateTask(odd900.id, form({ notes: "keep 900" }))).ok, true);
  assert.equal((await x.readTask(odd900.id)).durationMinutes, 900);

  // Changing to another odd value or clearing fails and preserves the stored value.
  assert.deepEqual(await x.updateTask(odd25.id, form({ durationMinutes: "20" })), {
    ok: false,
    code: "invalid",
    error: "estimateStep",
  });
  assert.deepEqual(await x.updateTask(odd25.id, form({ durationMinutes: "800" })), {
    ok: false,
    code: "invalid",
    error: "estimateRange",
  });
  assert.deepEqual(await x.updateTask(odd25.id, form({ durationMinutes: "" })), {
    ok: false,
    code: "invalid",
    error: "estimateRequired",
  });
  assert.equal((await x.readTask(odd25.id)).durationMinutes, 25);

  // Changing to a valid multiple of 15 succeeds.
  assert.equal((await x.updateTask(odd25.id, form({ durationMinutes: "30" }))).ok, true);
  assert.equal((await x.readTask(odd25.id)).durationMinutes, 30);

  // Totals with odd appointment minutes remain exact in minutes for 2-decimal display formatting.
  await x.addEvent(form({ title: "Odd appt", date: today, startTime: "16:00", durationMinutes: "40" }));
  assert.deepEqual((await getDay(x.a, today, now)).totals, { durationMinutes: 70, travelMinutes: 0 });
});

test("series enforce estimate edits, preserve legacy null on extend/stop/restore, and clear data removes all", async (t) => {
  const x = await setup(t);

  // Legacy unestimated series stays null when extended, stopped, and restored.
  const [legacySeries] = await db.insert(taskSeries).values({
    userId: x.a,
    title: "Legacy series",
    startDate: today,
    createdUntil: seriesHorizon(today),
    durationMinutes: null,
  }).returning();
  const [legacyFirst] = await db.insert(tasks).values({
    userId: x.a,
    seriesId: legacySeries.id,
    seriesDate: today,
    plannedDate: today,
    title: "Legacy series",
    durationMinutes: null,
  }).returning();

  const laterNow = vietnamInstant(addDays(today, 14), 10 * 60);
  const extendedIds = await extendSeriesForUser(x.a, laterNow);
  assert(extendedIds.length > 0);
  for (const id of extendedIds) {
    assert.equal((await x.readTask(id)).durationMinutes, null);
  }

  // Applying a missing duration to later sessions is rejected.
  assert.deepEqual(
    await x.applyToLaterSessions({ taskId: legacyFirst.id, seriesId: legacySeries.id, fields: ["durationMinutes"] }),
    { ok: false, code: "invalid", error: "estimateRequired" },
  );

  // Active series: edit estimate on pivot and apply to later sessions, skipping hand-changed duration.
  const pivotId = crypto.randomUUID();
  assert.equal(
    (await x.addTask(form({ id: pivotId, title: "Class", plannedDate: today, startTime: "19:30", durationMinutes: "60", repeatsWeekly: "true" }))).ok,
    true,
  );
  const [activeSeries] = await db.select().from(taskSeries).where(eq(taskSeries.title, "Class"));
  const sessions = (await db.select().from(tasks).where(eq(tasks.seriesId, activeSeries.id)))
    .sort((u, v) => (u.seriesDate ?? "").localeCompare(v.seriesDate ?? ""));
  const handChanged = sessions[1];
  const untouched = sessions[2];
  assert.equal((await x.updateTask(handChanged.id, form({ durationMinutes: "90" }))).ok, true);

  const edited = await x.updateTask(pivotId, form({ durationMinutes: "45" }));
  assert(edited.ok && edited.seriesApply);
  assert.equal((await x.applyToLaterSessions(edited.seriesApply)).ok, true);
  assert.equal((await x.readTask(handChanged.id)).durationMinutes, 90);
  assert.equal((await x.readTask(untouched.id)).durationMinutes, 45);
  assert.equal((await db.select().from(taskSeries).where(eq(taskSeries.id, activeSeries.id)))[0].durationMinutes, 45);

  // Direct odd applyToLaterSessions fails.
  await db.update(tasks).set({ durationMinutes: 25 }).where(eq(tasks.id, pivotId));
  assert.deepEqual(
    await x.applyToLaterSessions({ taskId: pivotId, seriesId: activeSeries.id, fields: ["durationMinutes"] }),
    { ok: false, code: "invalid", error: "estimateStep" },
  );

  // Stop and restore series with undo.
  const stopped = await x.updateTask(pivotId, form({ repeatsWeekly: "false", durationMinutes: "45" }));
  assert(stopped.ok && stopped.seriesStopUndo);
  assert.equal((await x.restoreSeries(stopped.seriesStopUndo)).ok, true);

  // Clear data removes null, odd, and valid estimate tasks and series cleanly.
  await db.insert(tasks).values({ userId: x.a, title: "Odd", durationMinutes: 17 });
  assert.equal((await x.clear()).ok, true);
  assert.deepEqual(await db.select().from(tasks).where(eq(tasks.userId, x.a)), []);
  assert.deepEqual(await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a)), []);
});
