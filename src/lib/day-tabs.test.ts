import assert from "node:assert/strict";
import { test } from "node:test";
import { dayTabContents, dayTabs, resolveDayTab } from "./day-tabs.ts";
import type { DayData, TimedItem } from "./schedule.ts";
import type { Task } from "../db/schema.ts";

const task = (id: string) => ({ id, plannedDate: "2026-12-26", dueDate: null }) as Task;
const timed = (id: string, done = false, kind = "task") => ({ id, done, kind, task: task(id) }) as TimedItem;
const data = (): DayData => ({ date: "2026-12-26", today: "2026-12-26", timed: [timed("timed"), timed("done-timed", true), timed("event", false, "event")], untimed: [task("untimed")], overdue: [task("overdue")], completed: [task("done")], totals: { durationMinutes: 60, travelMinutes: 0 }, gaps: [], next: null });

test("tab defaults preserve valid selections and date links open Schedule", () => {
  assert.deepEqual(dayTabs(true), ["overview", "schedule", "tasks", "done"]);
  assert.deepEqual(dayTabs(false), ["schedule", "tasks", "done"]);
  assert.deepEqual(dayTabs(true, true), ["schedule", "tasks", "done"]);
  assert.deepEqual(dayTabs(false, true), ["schedule", "tasks", "done"]);
  assert.equal(resolveDayTab(null, true), "overview");
  assert.equal(resolveDayTab(null, true, true), "schedule");
  assert.equal(resolveDayTab("overview", false), "schedule");
  assert.equal(resolveDayTab("overview", true, true), "overview");
  assert.equal(resolveDayTab("overview", true, false, true), "schedule");
  assert.equal(resolveDayTab(null, true, false, true), "schedule");
  assert.equal(resolveDayTab("tasks", true, false, true), "tasks");
  assert.equal(resolveDayTab("done", false, false, true), "done");
  assert.equal(resolveDayTab("bad", true, false, true), "schedule");
  assert.equal(resolveDayTab("done", false), "done");
  assert.equal(resolveDayTab("tasks", true), "tasks");
  assert.equal(resolveDayTab("bad", true), "overview");
});

test("tab contents count appointments, move completed timed tasks, deduplicate and exclude overdue on other days", () => {
  const day = data();
  let contents = dayTabContents(day);
  assert.deepEqual(contents.counts, { schedule: 2, tasks: 2, done: 2 });
  assert.equal(contents.all, 5);
  assert.equal(contents.doneOfDay, 2);
  assert.deepEqual(contents.done.map(t => t.id), ["done", "done-timed"]);
  day.timed[0].done = true;
  contents = dayTabContents(day);
  assert.deepEqual(contents.counts, { schedule: 1, tasks: 2, done: 3 });
  day.timed[0].done = false;
  assert.equal(dayTabContents(day).counts.schedule, 2);
  day.untimed = [];
  day.timed.push(timed("untimed"));
  assert.deepEqual(dayTabContents(day).counts, { schedule: 3, tasks: 1, done: 2 });
  day.date = "2026-12-27";
  assert.equal(dayTabContents(day).counts.tasks, 0);
  day.completed.push(task("done-timed"));
  assert.equal(dayTabContents(day).counts.done, 2);
});

test("finishing a task moves the done figure without changing the total of the day", () => {
  const figure = (day: DayData) => { const { doneOfDay, all } = dayTabContents(day); return `${doneOfDay}/${all}`; };
  const day = data();
  assert.equal(figure(day), "2/5");
  day.completed.push(...day.overdue.splice(0));
  assert.equal(figure(day), "3/5");
  // Work of a later day or without a day is listed as done today, but is not part of today's figure.
  day.completed.push({ ...task("future"), plannedDate: "2026-12-28" }, { ...task("undated"), plannedDate: null });
  assert.equal(figure(day), "3/5");
  assert.equal(dayTabContents(day).counts.done, 5);
});
