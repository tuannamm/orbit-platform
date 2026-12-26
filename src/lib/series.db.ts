import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { events, pushSubscriptions, taskSeries, tasks, user } from "../db/schema.ts";
import type { ActionResult } from "./tasks.ts";
import { addDays, vietnamInstant } from "./schedule.ts";

import { createIsolatedTestDatabase } from "./test-db.ts";

const isolated = await createIsolatedTestDatabase("series");
process.env.DATABASE_URL = isolated.databaseUrl;
process.env.QSTASH_URL = "http://127.0.0.1:1";

const { db } = await import("../db/index.ts");
const { createActions, getDay } = await import("./day.ts");
const { createSeriesActions, extendSeriesForUser, seriesHorizon } = await import("./series.ts");
const { createProjectActions, getProject, getProjects } = await import("./projects.ts");
const { createCategoryActions, createDefaultCategories, getCategories } = await import("./categories.ts");
const { createClearDataActions } = await import("./clear-data.ts");
const { daily, planOnOpen } = await import("./reminders.ts");
const { getRange } = await import("./calendar.ts");
const { getOverview } = await import("./overview.ts");
const { getReview } = await import("./review.ts");
const { exportData } = await import("./export.ts");

after(async () => {
  await db.$client.end();
  await isolated.drop();
});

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
const startTuesday = "2026-12-29";
const now = vietnamInstant(today, 10 * 60);

async function setup(t: TestContext) {
  const a = crypto.randomUUID();
  const b = crypto.randomUUID();
  await db.insert(user).values([a, b].map((id) => ({ id, name: "Series Test", email: `${id}@series.test` })));
  t.after(() => db.delete(user).where(inArray(user.id, [a, b])));
  await createDefaultCategories(a);
  await createDefaultCategories(b);
  const [catA, catA2] = await getCategories(a);
  let clock = now;
  const depsA = { getUser: async () => ({ id: a }), revalidate() {}, now: () => clock };
  const depsB = { getUser: async () => ({ id: b }), revalidate() {}, now: () => clock };
  const actionsA = {
    ...createActions(depsA),
    ...createSeriesActions(depsA),
    ...createProjectActions(depsA),
    ...createCategoryActions(depsA),
    ...createClearDataActions(depsA),
  };
  const actionsB = {
    ...createActions(depsB),
    ...createSeriesActions(depsB),
    ...createProjectActions(depsB),
  };
  async function sessionsOf(seriesId: string) {
    return db
      .select()
      .from(tasks)
      .where(and(eq(tasks.seriesId, seriesId), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.seriesDate), asc(tasks.id));
  }
  async function allRowsOf(seriesId: string) {
    return db.select().from(tasks).where(eq(tasks.seriesId, seriesId)).orderBy(asc(tasks.seriesDate), asc(tasks.id));
  }
  return {
    a,
    b,
    catA,
    catA2,
    actionsA,
    actionsB,
    sessionsOf,
    allRowsOf,
    setClock(value: Date) {
      clock = value;
    },
  };
}

test("switch on requires planned date, makes original task first session, and creates 12 weeks", async (t) => {
  const x = await setup(t);
  const noDateId = crypto.randomUUID();
  const rejectedAdd = await x.actionsA.addTask(form({ id: noDateId, title: "No date", durationMinutes: "30", repeatsWeekly: "true" }));
  assert.deepEqual(rejectedAdd, { ok: false, code: "invalid", error: "repeatPlannedDateRequired" });

  const taskId = crypto.randomUUID();
  assert((await x.actionsA.addTask(form({ id: taskId, title: "Tiếng Anh", durationMinutes: "30" }))).ok);
  const rejectedUpdate = await x.actionsA.updateTask(taskId, form({ repeatsWeekly: "true" }));
  assert.deepEqual(rejectedUpdate, { ok: false, code: "invalid", error: "repeatPlannedDateRequired" });

  const enabled = await x.actionsA.updateTask(
    taskId,
    form({
      plannedDate: startTuesday,
      startTime: "19:30",
      durationMinutes: "90",
      travelMinutes: "20",
      remindMinutes: "15",
      categoryId: x.catA.id,
      repeatsWeekly: "true",
    }),
  );
  assert.equal(enabled.ok, true);

  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  assert(series);
  assert.equal(series.startDate, startTuesday);
  assert.equal(series.createdUntil, seriesHorizon(today));
  assert.equal(series.startTime, "19:30:00");
  assert.equal(series.durationMinutes, 90);
  assert.equal(series.travelMinutes, 20);
  assert.equal(series.categoryId, x.catA.id);

  const sessions = await x.sessionsOf(series.id);
  assert.equal(sessions.length, 12);
  assert.equal(sessions[0].id, taskId);
  assert.equal(sessions[0].seriesDate, startTuesday);
  assert.equal(sessions[1].seriesDate, "2027-01-05");
  assert.equal(sessions.at(-1)?.seriesDate, "2027-03-16");
});

test("two-user isolation across actions and composite FK", async (t) => {
  const x = await setup(t);
  const id = crypto.randomUUID();
  assert(
    (
      await x.actionsA.addTask(
        form({
          id,
          title: "Private class",
          plannedDate: startTuesday,
          startTime: "19:30",
          durationMinutes: "60",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  assert(series);

  // User B cannot update, apply, or restore User A's series.
  assert.equal((await x.actionsB.updateTask(id, form({ title: "Hijack", repeatsWeekly: "false" }))).ok, false);
  assert.equal(
    (await x.actionsB.applyToLaterSessions({ taskId: id, seriesId: series.id, fields: ["title"] })).ok,
    false,
  );
  assert.equal((await x.actionsB.restoreSeries({ id: series.id, version: "1" })).ok, false);
  assert.equal((await exportData(x.b, now)).taskSeries.length, 0);

  // Database composite FK blocks attaching User B's task to User A's series.
  await assert.rejects(
    db.insert(tasks).values({
      userId: x.b,
      seriesId: series.id,
      seriesDate: "2027-06-01",
      plannedDate: "2027-06-01",
      title: "Cross-user",
    }),
    (error: Error) => error.cause instanceof Error && "code" in error.cause && error.cause.code === "23503",
  );
});

test("two overlapping concurrent extensions are idempotent without duplicate sessions", async (t) => {
  const x = await setup(t);
  assert(
    (
      await x.actionsA.addTask(
        form({
          id: crypto.randomUUID(),
          title: "Class",
          plannedDate: startTuesday,
          startTime: "19:30",
          durationMinutes: "90",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  const laterNow = vietnamInstant(addDays(today, 21), 600);
  const [firstIds, secondIds] = await Promise.all([
    extendSeriesForUser(x.a, laterNow),
    extendSeriesForUser(x.a, laterNow),
  ]);
  const totalCreated = firstIds.length + secondIds.length;
  assert.equal(totalCreated, 3);
  const sessions = await x.sessionsOf(series.id);
  assert.equal(sessions.length, 15);
  assert.equal(new Set(sessions.map((s) => s.seriesDate)).size, 15);
  const [afterSeries] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert.equal(afterSeries.createdUntil, seriesHorizon(addDays(today, 21)));
});

test("extension after deleting one session or the last open session never brings deleted sessions back", async (t) => {
  const x = await setup(t);
  assert(
    (
      await x.actionsA.addTask(
        form({
          id: crypto.randomUUID(),
          title: "Class",
          plannedDate: startTuesday,
          startTime: "19:30",
          durationMinutes: "90",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  const sessions = await x.sessionsOf(series.id);
  const deletedDate = sessions[1].seriesDate!;

  // Delete one session and delete the very last open session.
  assert((await x.actionsA.deleteTask(sessions[1].id)).ok);
  assert((await x.actionsA.deleteTask(sessions.at(-1)!.id)).ok);

  const [stillActive] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert.equal(stillActive.stoppedAt, null);

  // Advance clock 14 days and extend.
  const later = vietnamInstant(addDays(today, 14), 600);
  await extendSeriesForUser(x.a, later);

  const afterExtend = await x.sessionsOf(series.id);
  assert.equal(afterExtend.some((s) => s.seriesDate === deletedDate), false);
  assert.equal(afterExtend.some((s) => s.seriesDate === sessions.at(-1)!.seriesDate), false);
  assert.equal(afterExtend.some((s) => s.seriesDate === "2027-03-23"), true);
  assert.equal(afterExtend.some((s) => s.seriesDate === "2027-03-30"), true);
});

test("switching off in a middle session keeps earlier and finished later sessions, undo restores all", async (t) => {
  const x = await setup(t);
  assert(
    (
      await x.actionsA.addTask(
        form({
          id: crypto.randomUUID(),
          title: "Class",
          plannedDate: startTuesday,
          startTime: "19:30",
          durationMinutes: "90",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  const sessions = await x.sessionsOf(series.id);
  const earlier = sessions[0];
  const pivot = sessions[2];
  const doneLater = sessions[4];
  const openLater = sessions[3];

  assert((await x.actionsA.setTaskDone(doneLater.id, true)).ok);
  const stopped = await x.actionsA.updateTask(pivot.id, form({ repeatsWeekly: "false" }));
  assert(stopped.ok && stopped.seriesStopUndo);

  const remaining = await x.sessionsOf(series.id);
  assert.ok(remaining.some((s) => s.id === earlier.id));
  assert.ok(remaining.some((s) => s.id === doneLater.id));
  assert.equal(remaining.some((s) => s.id === openLater.id), false);
  assert.equal(remaining.some((s) => s.id === pivot.id), false);

  const [pivotRow] = await db.select().from(tasks).where(eq(tasks.id, pivot.id));
  assert.equal(pivotRow.seriesId, null);
  assert.equal(pivotRow.deletedAt, null);

  // Restore all sessions with undo.
  const restored = await x.actionsA.restoreSeries(stopped.seriesStopUndo);
  assert.equal(restored.ok, true);
  const afterRestore = await x.sessionsOf(series.id);
  assert.equal(afterRestore.length, 12);
  assert.ok(afterRestore.some((s) => s.id === pivot.id));
  assert.ok(afterRestore.some((s) => s.id === openLater.id));

  // Replaying undo is rejected as stale.
  const stale = await x.actionsA.restoreSeries(stopped.seriesStopUndo);
  assert.deepEqual(stale, { ok: false, code: "invalid", error: "undoStale" });

  // Editing pivot after stopping makes undo stale.
  const stoppedAgain = await x.actionsA.updateTask(pivot.id, form({ repeatsWeekly: "false" }));
  assert(stoppedAgain.ok && stoppedAgain.seriesStopUndo);
  assert((await x.actionsA.updateTask(pivot.id, form({ title: "Modified" }))).ok);
  assert.deepEqual(await x.actionsA.restoreSeries(stoppedAgain.seriesStopUndo), {
    ok: false,
    code: "invalid",
    error: "undoStale",
  });
});

test("save changes one session, date move offers nothing, apply skips hand-changed field safely", async (t) => {
  const x = await setup(t);
  assert(
    (
      await x.actionsA.addTask(
        form({
          id: crypto.randomUUID(),
          title: "English",
          plannedDate: startTuesday,
          startTime: "19:30",
          durationMinutes: "90",
          travelMinutes: "20",
          remindMinutes: "15",
          categoryId: x.catA.id,
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  const sessions = await x.sessionsOf(series.id);
  const pivot = sessions[1]; // 2027-01-05
  const handEdited = sessions[2]; // 2027-01-12
  const inboxSession = sessions[3]; // 2027-01-19
  const untouched = sessions[4]; // 2027-01-26

  // Moving planned day only offers nothing.
  const moved = await x.actionsA.updateTask(sessions[0].id, form({ plannedDate: "2026-12-30" }));
  assert(moved.ok && !moved.seriesApply);

  // Hand-change session 2 startTime only, and move session 3 to Inbox (plannedDate null).
  assert((await x.actionsA.updateTask(handEdited.id, form({ startTime: "21:00" }))).ok);
  assert((await x.actionsA.updateTask(inboxSession.id, form({ plannedDate: "" }))).ok);

  // Edit pivot startTime, durationMinutes, and categoryId.
  const edited = await x.actionsA.updateTask(
    pivot.id,
    form({ startTime: "20:00", durationMinutes: "60", categoryId: x.catA2.id }),
  );
  assert(edited.ok && edited.seriesApply);
  assert.deepEqual(edited.seriesApply.fields.sort(), ["categoryId", "durationMinutes", "startTime"]);

  // Before applying, other sessions are unchanged.
  const [untouchedBefore] = await db.select().from(tasks).where(eq(tasks.id, untouched.id));
  assert.equal(untouchedBefore.startTime, "19:30:00");
  assert.equal(untouchedBefore.durationMinutes, 90);

  assert((await x.actionsA.applyToLaterSessions(edited.seriesApply)).ok);

  const [seriesAfter] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert.equal(seriesAfter.startTime, "20:00:00");
  assert.equal(seriesAfter.durationMinutes, 60);
  assert.equal(seriesAfter.categoryId, x.catA2.id);

  // Hand-changed session keeps custom startTime but updates untouched durationMinutes & categoryId.
  const [handAfter] = await db.select().from(tasks).where(eq(tasks.id, handEdited.id));
  assert.equal(handAfter.startTime, "21:00:00");
  assert.equal(handAfter.durationMinutes, 60);
  assert.equal(handAfter.categoryId, x.catA2.id);

  // Inbox session stays untimed (plannedDate null check holds) while updating duration & category.
  const [inboxAfter] = await db.select().from(tasks).where(eq(tasks.id, inboxSession.id));
  assert.equal(inboxAfter.plannedDate, null);
  assert.equal(inboxAfter.startTime, null);
  assert.equal(inboxAfter.durationMinutes, 60);
  assert.equal(inboxAfter.categoryId, x.catA2.id);

  // Untouched later session updates all three fields.
  const [untouchedAfter] = await db.select().from(tasks).where(eq(tasks.id, untouched.id));
  assert.equal(untouchedAfter.startTime, "20:00:00");
  assert.equal(untouchedAfter.durationMinutes, 60);
  assert.equal(untouchedAfter.categoryId, x.catA2.id);

  // Earlier session (sessions[0]) is untouched.
  const [earlierAfter] = await db.select().from(tasks).where(eq(tasks.id, sessions[0].id));
  assert.equal(earlierAfter.startTime, "19:30:00");
  assert.equal(earlierAfter.durationMinutes, 90);
});

test("reminder planner extends without double publishing and stays inside 48 hours", async (t) => {
  const x = await setup(t);
  await db.insert(pushSubscriptions).values({ userId: x.a, endpoint: x.a, auth: "a", p256dh: "p" });

  // Create a series starting today at 19:30 Vietnam time so reminders fall inside 48h.
  const atNow = vietnamInstant(today, 9 * 60);
  x.setClock(atNow);
  assert(
    (
      await x.actionsA.addTask(
        form({
          id: crypto.randomUUID(),
          title: "Reminder class",
          plannedDate: today,
          startTime: "19:30",
          durationMinutes: "90",
          travelMinutes: "20",
          remindMinutes: "15",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  // Second user without push subscriptions still gets extended by daily().
  assert(
    (
      await x.actionsB.addTask(
        form({
          id: crypto.randomUUID(),
          title: "No push class",
          plannedDate: startTuesday,
          startTime: "19:30",
          durationMinutes: "60",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );

  // Force createdUntil behind the new clock by advancing 7 days.
  const nextWeek = vietnamInstant(addDays(today, 7), 9 * 60);
  const openPublished: { kind: string; id?: string; date: string; at: string }[] = [];
  const openResult = await planOnOpen(x.a, nextWeek, async (message) => {
    openPublished.push(message);
  });
  assert.deepEqual(openResult, {});
  const endOpen = +nextWeek + 48 * 3600000;
  for (const msg of openPublished) {
    assert(Date.parse(msg.at) >= +nextWeek && Date.parse(msg.at) < endOpen);
  }
  const openTaskKeys = openPublished.filter((m) => m.kind === "task").map((m) => `${m.id}:${m.date}:${m.at}`);
  assert.equal(openTaskKeys.length, new Set(openTaskKeys).size);
  assert.equal(openTaskKeys.length, 1);

  const [seriesA] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  assert.equal(seriesA.createdUntil, seriesHorizon(addDays(today, 7)));

  const dailyPublished: { kind: string; id?: string; date: string; at: string }[] = [];
  const status = await daily(nextWeek, async (message) => {
    dailyPublished.push(message);
  });
  assert.equal(status, 200);
  const dailyTaskKeys = dailyPublished.filter((m) => m.kind === "task").map((m) => `${m.id}:${m.date}:${m.at}`);
  assert.equal(dailyTaskKeys.length, new Set(dailyTaskKeys).size);
  const [seriesB] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.b));
  assert.equal(seriesB.createdUntil, seriesHorizon(addDays(today, 7)));
});

test("project collapsing, progress up to today, finish/delete, category null, clear, export, events", async (t) => {
  const x = await setup(t);
  const project = unwrap(await x.actionsA.addProject(form({ name: "English Course", categoryId: x.catA.id }))).project;
  const stage = unwrap(await x.actionsA.addStage(project.id, "Classes")).stage;

  // Series starting today so 1 session is due today and 12 more span through +84 days (13 total).
  assert(
    (
      await x.actionsA.addTask(
        form({
          id: crypto.randomUUID(),
          title: "English Class",
          projectId: project.id,
          stageId: stage.id,
          plannedDate: today,
          startTime: "19:30",
          durationMinutes: "90",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  const [series] = await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a));
  const sessions = await x.sessionsOf(series.id);

  // Project progress counts sessions up to today only; list collapses future sessions.
  const detail = await getProject(x.a, project.id, today);
  assert(detail);
  assert.deepEqual(detail.progress, { done: 0, total: 1 });
  assert.equal(detail.openTaskCount, 13);
  assert.equal(detail.stages[0].tasks.length, 1);
  assert.equal(detail.stages[0].tasks[0].id, sessions[0].id);
  assert.equal((await getProjects(x.a, today))[0].nextTask?.id, sessions[0].id);

  // Day, Calendar, Overview, and Review show every session on its day.
  assert.equal((await getDay(x.a, today, now)).timed.length, 1);
  assert.equal((await getRange(x.a, today, addDays(today, 14))).filter((r) => r.kind === "task").length, 3);
  assert.equal((await getOverview(x.a, now)).openToday, 1);
  assert.equal((await getReview(x.a, now)).tasks.length, 1);

  // Deleting category sets template categoryId to null; undo restores it.
  const deletedCat = unwrap(await x.actionsA.deleteCategory(x.catA.id));
  assert.equal((await db.select().from(taskSeries).where(eq(taskSeries.id, series.id)))[0].categoryId, null);
  assert((await x.actionsA.restoreCategory(deletedCat.undo)).ok);
  assert.equal((await db.select().from(taskSeries).where(eq(taskSeries.id, series.id)))[0].categoryId, x.catA.id);

  // Export v4 contains taskSeries and task seriesId/seriesDate without leaking private fields.
  const exported = await exportData(x.a, now);
  assert.equal(exported.formatVersion, 4);
  assert.equal(exported.taskSeries.length, 1);
  assert.equal(exported.taskSeries[0].id, series.id);
  assert.equal(exported.tasks[0].seriesId, series.id);
  const rawJson = JSON.stringify(exported);
  for (const forbidden of [x.a, x.b, "userId", "categoryUndoId", "deletedAt"]) {
    assert.equal(rawJson.includes(forbidden), false);
  }

  // Finish with detach keeps series running without the project; restore re-attaches it.
  const detached = unwrap(await x.actionsA.finishProject(project.id, "detach"));
  const [afterDetach] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert.equal(afterDetach.stoppedAt, null);
  assert.equal(afterDetach.projectId, null);
  assert((await x.actionsA.restoreProject(detached.undo)).ok);
  const [afterReattach] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert.equal(afterReattach.projectId, project.id);
  assert.equal(afterReattach.stageId, stage.id);

  // Delete with delete stops series; restore un-stops it.
  const removed = unwrap(await x.actionsA.deleteProject(project.id, "delete"));
  const [afterDelete] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert(afterDelete.stoppedAt !== null);
  assert((await x.actionsA.restoreProject(removed.undo)).ok);
  const [afterUnstop] = await db.select().from(taskSeries).where(eq(taskSeries.id, series.id));
  assert.equal(afterUnstop.stoppedAt, null);

  // Weekly appointments remain independent.
  assert(
    (
      await x.actionsA.addEvent(
        form({ title: "Event", date: startTuesday, startTime: "10:00", durationMinutes: "60", repeatsWeekly: "true" }),
      )
    ).ok,
  );
  assert.equal((await db.select().from(events).where(eq(events.userId, x.a))).length, 1);

  // Clear data removes series for caller only.
  assert(
    (
      await x.actionsB.addTask(
        form({
          id: crypto.randomUUID(),
          title: "Other user class",
          plannedDate: startTuesday,
          startTime: "18:00",
          durationMinutes: "60",
          repeatsWeekly: "true",
        }),
      )
    ).ok,
  );
  assert((await x.actionsA.clear()).ok);
  assert.deepEqual(await db.select().from(taskSeries).where(eq(taskSeries.userId, x.a)), []);
  assert.equal((await db.select().from(taskSeries).where(eq(taskSeries.userId, x.b))).length, 1);
});
