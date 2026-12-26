import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TimedItem } from "./schedule.ts";
import {
  buildTaskProjectUpdateFields,
  buildEventUpdateFields,
  buildTaskUpdateFields,
  eventSnapshotFromItem,
  mergeTimelineRows,
  taskSnapshotFromItem,
  type TaskFormSnapshot,
} from "./timeline.ts";

function makeItem(partial: Partial<TimedItem> & Pick<TimedItem, "kind" | "id" | "title" | "startTime" | "endTime" | "durationMinutes" | "travelMinutes" | "leaveTime" | "leavesPreviousDay">): TimedItem {
  const base = {
    date: "2026-12-25",
    endsNextDay: false,
    done: false,
    overlaps: [],
    ...partial,
  };
  if (partial.kind === "task") {
    return { ...base, kind: "task", task: {} as never };
  }
  return { ...base, kind: "event", event: {} as never };
}

describe("timeline & task update helpers", () => {
  it("preserves untimed task duration estimate and avoids sending unchanged groups", () => {
    const initial: TaskFormSnapshot = {
      title: "Kiểm tra hóa đơn",
      notes: "",
      plannedDate: "2026-12-25",
      dueDate: "",
      startTime: "",
      durationMinutes: "45",
      travelMinutes: "0",
      remindMinutes: "15",
    };

    // Editing notes only must NOT send or wipe durationMinutes
    const notesOnly = buildTaskUpdateFields(initial, { ...initial, notes: "Nhắc gọi điện" });
    assert.deepEqual(notesOnly, [["notes", "Nhắc gọi điện"]]);

    // Clearing duration without start time sends the dependent group cleanly
    const clearDuration = buildTaskUpdateFields(initial, { ...initial, durationMinutes: "" });
    assert.deepEqual(clearDuration, [
      ["plannedDate", "2026-12-25"],
      ["startTime", ""],
      ["durationMinutes", ""],
    ]);

    // Setting duration without start time sends the dependent group cleanly
    const setDuration = buildTaskUpdateFields(
      { ...initial, durationMinutes: "" },
      { ...initial, durationMinutes: "60" },
    );
    assert.deepEqual(setDuration, [
      ["plannedDate", "2026-12-25"],
      ["startTime", ""],
      ["durationMinutes", "60"],
    ]);
  });

  it("sorts leave rows, start rows, and gaps independently including previous-day leave", () => {
    const taskAt10 = makeItem({
      kind: "task",
      id: "t1",
      title: "Gọi khách",
      startTime: "10:00",
      endTime: "10:15",
      durationMinutes: 15,
      travelMinutes: 0,
      leaveTime: null,
      leavesPreviousDay: false,
    });
    const eventAt1030 = makeItem({
      kind: "event",
      id: "e1",
      title: "Họp ở sân bay",
      startTime: "10:30",
      endTime: "11:30",
      durationMinutes: 60,
      travelMinutes: 90,
      leaveTime: "09:00",
      leavesPreviousDay: false,
    });
    const overnightEvent = makeItem({
      kind: "event",
      id: "e2",
      title: "Đón người thân",
      startTime: "00:15",
      endTime: "01:00",
      durationMinutes: 45,
      travelMinutes: 45,
      leaveTime: "23:30",
      leavesPreviousDay: true,
    });

    const rows = mergeTimelineRows(
      [taskAt10, eventAt1030, overnightEvent],
      [{ start: "01:00", end: "09:00", minutes: 480 }],
    );

    const summary = rows.map((r) =>
      r.kind === "gap" ? `gap:${r.gap.start}` : `${r.kind}:${r.item.id}:${r.kind === "leave" ? r.item.leaveTime : r.item.startTime}`,
    );
    assert.deepEqual(summary, [
      "leave:e2:23:30",
      "start:e2:00:15",
      "gap:01:00",
      "leave:e1:09:00",
      "start:t1:10:00",
      "start:e1:10:30",
    ]);
  });

  it("diffs a remounted task draft against the opened item so concurrent title edits are preserved", () => {
    const openedItem = {
      title: "Gate4 private task",
      notes: "",
      plannedDate: null,
      dueDate: null,
      startTime: null,
      durationMinutes: null,
      travelMinutes: 0,
      remindMinutes: null,
    };
    const draftFields = { ...taskSnapshotFromItem(openedItem), notes: "draft notes" };

    // Diffing against openedItem sends only notes
    assert.deepEqual(buildTaskUpdateFields(taskSnapshotFromItem(openedItem), draftFields), [
      ["notes", "draft notes"],
    ]);

    // Diffing for "Hôm nay" sends notes + the date/time/duration group, not title
    assert.deepEqual(
      buildTaskUpdateFields(taskSnapshotFromItem(openedItem), {
        ...draftFields,
        plannedDate: "2026-12-25",
      }),
      [
        ["notes", "draft notes"],
        ["plannedDate", "2026-12-25"],
        ["startTime", ""],
        ["durationMinutes", ""],
      ],
    );
  });

  it("diffs a remounted event draft against the opened item so concurrent title edits are preserved", () => {
    const openedEvent = {
      title: "Họp dự án",
      location: "Phòng A",
      date: "2026-12-25",
      startTime: "10:00:00",
      durationMinutes: 60,
      travelMinutes: 15,
      remindMinutes: 15,
      repeatsWeekly: false,
      repeatUntil: null,
    };
    const draftFields = { ...eventSnapshotFromItem(openedEvent, "2026-12-25"), location: "Phòng B" };

    // Diffing against openedEvent sends only location
    assert.deepEqual(buildEventUpdateFields(eventSnapshotFromItem(openedEvent, "2026-12-25"), draftFields), [
      ["location", "Phòng B"],
    ]);

    // Changing date sends the dependent group (date, repeatsWeekly, repeatUntil) without title
    assert.deepEqual(
      buildEventUpdateFields(eventSnapshotFromItem(openedEvent, "2026-12-25"), {
        ...draftFields,
        date: "2026-12-26",
      }),
      [
        ["location", "Phòng B"],
        ["date", "2026-12-26"],
        ["repeatsWeekly", ""],
        ["repeatUntil", ""],
      ],
    );
  });
});

describe("task project partial updates", () => {
  it("omits unchanged membership when editing other fields", () => {
    assert.deepEqual(buildTaskProjectUpdateFields({ projectId: "p", stageId: "s" }, { projectId: "p", stageId: "s" }), []);
  });
  it("sends only the changed stage within the same project", () => {
    assert.deepEqual(buildTaskProjectUpdateFields({ projectId: "p", stageId: "s" }, { projectId: "p", stageId: null }), [["stageId", ""]]);
  });
  it("clears stage explicitly when moving to another project", () => {
    assert.deepEqual(buildTaskProjectUpdateFields({ projectId: "p", stageId: "s" }, { projectId: "q", stageId: null }), [["projectId", "q"], ["stageId", ""]]);
  });
  it("detaches both IDs and preserves an explicit destination stage", () => {
    assert.deepEqual(buildTaskProjectUpdateFields({ projectId: "p", stageId: "s" }, { projectId: null, stageId: null }), [["projectId", ""], ["stageId", ""]]);
    assert.deepEqual(buildTaskProjectUpdateFields({ projectId: null, stageId: null }, { projectId: "p", stageId: "s" }), [["projectId", "p"], ["stageId", "s"]]);
  });
});
