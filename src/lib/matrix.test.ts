import assert from "node:assert/strict";
import { test } from "node:test";
import { compareMatrixTasks, isTodayTask, matrixTodayOnly, QUADRANTS, quadrantPriority, taskPriority, urgencyOverride } from "./matrix.ts";
import { localDate, mergeTaskUpdate, parseUpdateTaskForm } from "./tasks.ts";

const today = "2026-12-26";
const task = { important: true, urgent: null, dueDate: null };

test("explicit quadrant selections survive due date changes even for unestimated tasks", () => {
  const existing = { title: "Task", notes: "", plannedDate: null, dueDate: null, startTime: null, durationMinutes: null, travelMinutes: 0, remindMinutes: null };
  for (const key of QUADRANTS) {
    const saved = mergeTaskUpdate(existing, quadrantPriority(key), today);
    for (const dueDate of [null, today]) {
      assert.equal(taskPriority({ important: saved.important ?? null, urgent: saved.urgent ?? null, dueDate }, today).quadrant, key);
    }
  }
});

test("automatic urgency includes today + 2 and overdue, excludes + 3 and no due date", () => {
  for (const dueDate of ["2026-12-20", today, "2026-12-28"]) {
    assert.equal(taskPriority({ ...task, dueDate }, today).quadrant, "doNow");
  }
  for (const dueDate of ["2026-12-29", null]) {
    assert.equal(taskPriority({ ...task, dueDate }, today).quadrant, "schedule");
  }
});

test("unsorted stays separate regardless of urgency; false importance reaches both lower quadrants", () => {
  for (const urgent of [null, true, false]) assert.equal(taskPriority({ ...task, important: null, urgent }, today).quadrant, "unsorted");
  assert.equal(taskPriority({ ...task, important: false, urgent: true }, today).quadrant, "quick");
  assert.equal(taskPriority({ ...task, important: false }, today).quadrant, "drop");
});

test("manual urgency on and off override due dates; matching manual values return to automatic", () => {
  assert.equal(taskPriority({ ...task, urgent: true }, today).urgent, true);
  assert.equal(taskPriority({ ...task, dueDate: today, urgent: false }, today).urgent, false);
  assert.equal(urgencyOverride(true, today, today), null);
  assert.equal(urgencyOverride(false, null, today), null);
  assert.equal(urgencyOverride(true, null, today), true);
  assert.equal(urgencyOverride(false, today, today), false);
  assert.equal(urgencyOverride(null, today, today), null);
});

test("automatic urgency crosses Vietnam midnight, month and year boundaries", () => {
  const dueDate = "2027-01-02";
  assert.equal(taskPriority({ ...task, dueDate }, localDate(new Date("2026-12-30T16:59:59Z"))).urgent, false);
  assert.equal(taskPriority({ ...task, dueDate }, localDate(new Date("2026-12-30T17:00:00Z"))).urgent, true);
});

test("today scope follows planned date first, then due date, including overdue", () => {
  const cases: [string | null, string | null, boolean][] = [
    [null, null, false], [today, null, true], ["2026-12-25", null, true],
    [null, today, true], [null, "2026-12-25", true],
    ["2026-12-27", "2026-12-25", false], [null, "2026-12-27", false],
  ];
  for (const [plannedDate, dueDate, expected] of cases) assert.equal(isTodayTask({ plannedDate, dueDate }, today), expected);
});

test("matrix orders due date, planned date/time, oldest, then id; null dates come last", () => {
  const base = { id: "a", dueDate: null, plannedDate: null, startTime: null, createdAt: new Date("2026-01-01Z") };
  const rows = [base, { ...base, id: "b", dueDate: today }, { ...base, id: "c", dueDate: today, plannedDate: today },
    { ...base, id: "d", dueDate: today, plannedDate: today, startTime: "09:00" },
    { ...base, id: "e", dueDate: today, plannedDate: today, startTime: "09:00", createdAt: new Date("2025-01-01Z") }];
  assert.deepEqual(rows.sort(compareMatrixTasks).map(row => row.id), ["e", "d", "c", "b", "a"]);
});

test("priority fields accept only null and boolean strings; unrelated edits omit importance", () => {
  const form = new FormData();
  form.set("important", "yes");
  assert.throws(() => parseUpdateTaskForm(form));
  form.set("important", "");
  assert.deepEqual(parseUpdateTaskForm(form), { important: null });
  const existing = { title: "Task", notes: "", plannedDate: null, dueDate: today, startTime: null, durationMinutes: 30, travelMinutes: 0, remindMinutes: null, important: null, urgent: false };
  assert.equal(Object.hasOwn(mergeTaskUpdate(existing, { notes: "changed" }, today), "important"), false);
  assert.equal(Object.hasOwn(mergeTaskUpdate(existing, { notes: "changed" }, today), "urgent"), false);
  assert.equal(mergeTaskUpdate(existing, { urgent: true }, today).urgent, null);
  assert.equal(mergeTaskUpdate(existing, { urgent: null }, today).urgent, null);
});

test("matrix defaults to Today and preserves explicit legacy scopes", () => {
  assert.equal(matrixTodayOnly(null), true);
  assert.equal(matrixTodayOnly("today"), true);
  assert.equal(matrixTodayOnly("all"), false);
});
