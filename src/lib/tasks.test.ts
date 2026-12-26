import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTION_ERROR,
  EVENT_DURATION_DEFAULT,
  LOCATION_MAX,
  NOTES_MAX,
  REMIND_DEFAULT,
  TITLE_MAX,
  ValidationError,
  callTaskAction,
  formatLogError,
  groupTasks,
  localDate,
  localTimeMinutes,
  mergeEventUpdate,
  mergeTaskUpdate,
  parseAddEventForm,
  parseAddTaskForm,
  parseDate,
  parseDone,
  parseDuration,
  parseEventId,
  parseFormBoolean,
  parseLocation,
  parseMonth,
  parseNotes,
  parseRemind,
  parseRequiredDate,
  parseRequiredDuration,
  parseRequiredTime,
  parseTaskEstimate,
  parseTaskId,
  parseTime,
  parseTitle,
  parseTravel,
  parseUpdateEventForm,
  parseUpdateTaskForm,
  isValidTaskEstimate,
  validateTaskEstimate,
  runDataAction,
  runTaskAction,
} from "./tasks.ts";

test("localDate uses Vietnam time, not UTC", () => {
  assert.equal(localDate(new Date("2026-12-25T16:59:59Z")), "2026-12-25");
  assert.equal(localDate(new Date("2026-12-25T17:00:00Z")), "2026-12-26");
});

test("parseDate accepts empty or real dates only", () => {
  assert.equal(parseDate(""), null);
  assert.equal(parseDate("2028-02-29"), "2028-02-29");
  for (const bad of ["2026-02-29", "2026-02-30", "2026-13-01", "0000-01-01", "25/12/2026", null]) {
    assert.throws(() => parseDate(bad), ValidationError);
  }
});

test("parseTaskId accepts canonical UUIDs only", () => {
  assert.equal(parseTaskId("550e8400-e29b-41d4-a716-446655440000"), "550e8400-e29b-41d4-a716-446655440000");
  assert.equal(parseTaskId("550E8400-E29B-41D4-A716-446655440000"), "550E8400-E29B-41D4-A716-446655440000");
  for (const bad of [
    "",
    " 550e8400-e29b-41d4-a716-446655440000 ",
    "not-a-uuid",
    "550e8400-e29b-41d4-a716-44665544000g",
    null,
    undefined,
    123,
    {},
  ]) {
    assert.throws(() => parseTaskId(bad), ValidationError);
  }
});

test("parseDone accepts booleans only", () => {
  assert.equal(parseDone(true), true);
  assert.equal(parseDone(false), false);
  for (const bad of ["true", "false", 1, 0, null, undefined, {}]) {
    assert.throws(() => parseDone(bad), ValidationError);
  }
});

test("parseTitle trims and rejects blank, null-byte, non-string, or oversized titles", () => {
  assert.equal(parseTitle("  Mua sữa "), "Mua sữa");
  assert.throws(
    () => parseTitle(""),
    (error) => error instanceof ValidationError && error.message === "titleRequired",
  );
  assert.throws(
    () => parseTitle("   "),
    (error) => error instanceof ValidationError && error.message === "titleRequired",
  );
  for (const bad of ["a".repeat(TITLE_MAX + 1), "abc\0def", null, 123]) {
    assert.throws(() => parseTitle(bad), ValidationError);
  }
});

test("parseNotes validates string type, null bytes, and length limit", () => {
  assert.equal(parseNotes(""), "");
  assert.equal(parseNotes("Ghi chú\nDòng 2"), "Ghi chú\nDòng 2");
  assert.equal(parseNotes("a".repeat(NOTES_MAX)).length, NOTES_MAX);
  for (const bad of ["a".repeat(NOTES_MAX + 1), "abc\0def", null, 123]) {
    assert.throws(() => parseNotes(bad), ValidationError);
  }
});

test("parseAddTaskForm and parseUpdateTaskForm handle optional fields, absent vs empty, and invalid combinations", () => {
  // Missing estimate (e.g. from an open page during release) returns a readable estimateRequired error.
  const missingEstimate = new FormData();
  missingEstimate.set("title", "  Mua sữa ");
  assert.throws(
    () => parseAddTaskForm(missingEstimate),
    (error) => error instanceof ValidationError && error.key === "estimateRequired",
  );

  const addForm = new FormData();
  addForm.set("title", "  Mua sữa ");
  addForm.set("durationMinutes", "30");
  assert.deepEqual(parseAddTaskForm(addForm), {
    title: "Mua sữa",
    notes: "",
    plannedDate: null,
    dueDate: null,
    startTime: null,
    durationMinutes: 30,
    travelMinutes: 0,
    remindMinutes: REMIND_DEFAULT,
  });

  const timedAdd = new FormData();
  timedAdd.set("title", "Viết báo cáo");
  timedAdd.set("notes", "Chi tiết");
  timedAdd.set("plannedDate", "2026-12-28");
  timedAdd.set("dueDate", "2026-12-26"); // planned after due allowed
  timedAdd.set("startTime", "09:30");
  timedAdd.set("durationMinutes", "90");
  timedAdd.set("travelMinutes", "15");
  timedAdd.set("remindMinutes", ""); // explicit empty = no reminder
  assert.deepEqual(parseAddTaskForm(timedAdd), {
    title: "Viết báo cáo",
    notes: "Chi tiết",
    plannedDate: "2026-12-28",
    dueDate: "2026-12-26",
    startTime: "09:30",
    durationMinutes: 90,
    travelMinutes: 15,
    remindMinutes: null,
  });

  const untimedDuration = new FormData();
  untimedDuration.set("title", "Đọc sách");
  untimedDuration.set("durationMinutes", "45");
  untimedDuration.set("remindMinutes", "0");
  assert.equal(parseAddTaskForm(untimedDuration).durationMinutes, 45);
  assert.equal(parseAddTaskForm(untimedDuration).remindMinutes, 0);

  for (const badAdd of [
    { title: "Thiếu ngày", startTime: "09:00", durationMinutes: "30" },
    { title: "Thiếu thời lượng", plannedDate: "2026-12-25", startTime: "09:00" },
  ]) {
    const f = new FormData();
    for (const [k, v] of Object.entries(badAdd)) f.set(k, v);
    assert.throws(() => parseAddTaskForm(f), ValidationError);
  }

  // Legacy 4-field form keeps omitted timing fields untouched.
  const updateForm = new FormData();
  updateForm.set("title", "  Mua sữa tươi ");
  updateForm.set("notes", "Ghi chú\nDòng 2");
  updateForm.set("plannedDate", "");
  updateForm.set("dueDate", "2026-12-30");
  assert.deepEqual(parseUpdateTaskForm(updateForm), {
    title: "Mua sữa tươi",
    notes: "Ghi chú\nDòng 2",
    plannedDate: null,
    dueDate: "2026-12-30",
  });

  const partialClear = new FormData();
  partialClear.set("remindMinutes", "");
  partialClear.set("travelMinutes", "");
  partialClear.set("startTime", "");
  assert.deepEqual(parseUpdateTaskForm(partialClear), {
    startTime: null,
    travelMinutes: 0,
    remindMinutes: null,
  });

  const emptyForm = new FormData();
  assert.throws(() => parseUpdateTaskForm(emptyForm), ValidationError);

  const contradictory = new FormData();
  contradictory.set("plannedDate", "");
  contradictory.set("startTime", "09:00");
  assert.throws(() => parseUpdateTaskForm(contradictory), ValidationError);

  const contradictoryDuration = new FormData();
  contradictoryDuration.set("startTime", "09:00");
  contradictoryDuration.set("durationMinutes", "");
  assert.throws(
    () => parseUpdateTaskForm(contradictoryDuration),
    (error) => error instanceof ValidationError && error.key === "estimateRequired",
  );

  const clearEstimateOnly = new FormData();
  clearEstimateOnly.set("durationMinutes", "");
  assert.throws(
    () => parseUpdateTaskForm(clearEstimateOnly),
    (error) => error instanceof ValidationError && error.key === "estimateRequired",
  );

  // Odd integers remain parseable on update so unchanged legacy values can stay on edit; mergeTaskUpdate enforces rules on changes.
  const legacyOddUpdate = new FormData();
  legacyOddUpdate.set("durationMinutes", "25");
  assert.deepEqual(parseUpdateTaskForm(legacyOddUpdate), { durationMinutes: 25 });

  for (const bad of [null, undefined, { title: "Việc" }, "title=Việc"]) {
    assert.throws(() => parseAddTaskForm(bad), ValidationError);
    assert.throws(() => parseUpdateTaskForm(bad), ValidationError);
  }

  for (const field of ["title", "notes", "plannedDate", "startTime", "durationMinutes", "travelMinutes", "remindMinutes"]) {
    const fileForm = new FormData();
    fileForm.set("title", "Việc");
    if (field !== "durationMinutes") fileForm.set("durationMinutes", "30");
    fileForm.set(field, new Blob(["data"]), "file.txt");
    assert.throws(() => parseUpdateTaskForm(fileForm), ValidationError);
    assert.throws(() => parseAddTaskForm(fileForm), ValidationError);
  }

  const blankTitleForm = new FormData();
  blankTitleForm.set("title", "   ");
  assert.throws(() => parseUpdateTaskForm(blankTitleForm), ValidationError);

  const badDateForm = new FormData();
  badDateForm.set("plannedDate", "2026-02-30");
  assert.throws(() => parseUpdateTaskForm(badDateForm), ValidationError);
});

test("step 2 scalar parsers and localTimeMinutes enforce bounds", () => {
  assert.equal(localTimeMinutes(new Date("2026-12-25T16:59:59Z")), 23 * 60 + 59);
  assert.equal(localTimeMinutes(new Date("2026-12-25T17:00:00Z")), 0);

  assert.equal(parseEventId("550e8400-e29b-41d4-a716-446655440000"), "550e8400-e29b-41d4-a716-446655440000");
  assert.throws(() => parseEventId("not-a-uuid"), ValidationError);
  assert.equal(parseRequiredDate("2026-12-25"), "2026-12-25");
  assert.throws(() => parseRequiredDate(""), ValidationError);

  assert.equal(parseMonth("2026-12"), "2026-12");
  for (const bad of ["", "2026-00", "2026-13", "0000-01", "2026-1", "2026-12-01", null]) {
    assert.throws(() => parseMonth(bad), ValidationError);
  }

  assert.equal(parseTime(""), null);
  assert.equal(parseTime("09:05"), "09:05");
  assert.equal(parseTime("09:05:00"), "09:05");
  assert.equal(parseRequiredTime("23:59"), "23:59");
  assert.throws(() => parseRequiredTime(""), ValidationError);
  for (const bad of ["9:05", "24:00", "09:60", "09:05:15", "09:05:0", null]) {
    assert.throws(() => parseTime(bad), ValidationError);
  }

  assert.equal(parseDuration(""), null);
  assert.equal(parseDuration("1"), 1);
  assert.equal(parseDuration("1440"), 1440);
  assert.equal(parseRequiredDuration("60"), 60);
  assert.throws(() => parseRequiredDuration(""), ValidationError);
  for (const bad of ["0", "-1", "1441", "1.5", "abc", " 60 ", null]) {
    assert.throws(() => parseDuration(bad), ValidationError);
  }

  for (const valid of ["15", "30", "45", "60", "720"]) {
    assert.equal(parseTaskEstimate(valid), Number(valid));
    assert.equal(isValidTaskEstimate(Number(valid)), true);
    assert.equal(validateTaskEstimate(Number(valid)), Number(valid));
  }
  for (const missing of ["", null, undefined]) {
    assert.throws(() => parseTaskEstimate(missing), (e) => e instanceof ValidationError && e.key === "estimateRequired");
  }
  for (const invalid of ["abc", "1.5", "-15", " 30 ", 30]) {
    assert.throws(() => parseTaskEstimate(invalid), (e) => e instanceof ValidationError && e.key === "estimateInvalid");
  }
  for (const outOfRange of ["0", "14", "721", "735", "1440"]) {
    assert.throws(() => parseTaskEstimate(outOfRange), (e) => e instanceof ValidationError && e.key === "estimateRange");
    assert.equal(isValidTaskEstimate(Number(outOfRange)), false);
  }
  for (const badStep of ["16", "20", "25", "700"]) {
    assert.throws(() => parseTaskEstimate(badStep), (e) => e instanceof ValidationError && e.key === "estimateStep");
    assert.equal(isValidTaskEstimate(Number(badStep)), false);
  }

  assert.equal(parseTravel(""), 0);
  assert.equal(parseTravel("0"), 0);
  assert.equal(parseTravel("720"), 720);
  for (const bad of ["-1", "721", "12.5", "abc", null]) {
    assert.throws(() => parseTravel(bad), ValidationError);
  }

  assert.equal(parseRemind(""), null);
  assert.equal(parseRemind("0"), 0);
  assert.equal(parseRemind("1440"), 1440);
  for (const bad of ["-1", "1441", "15.5", "abc", null]) {
    assert.throws(() => parseRemind(bad), ValidationError);
  }

  assert.equal(parseLocation(""), "");
  assert.equal(parseLocation("  Phòng họp A "), "Phòng họp A");
  assert.equal(parseLocation("a".repeat(LOCATION_MAX)).length, LOCATION_MAX);
  for (const bad of ["a".repeat(LOCATION_MAX + 1), "abc\0def", null, 123]) {
    assert.throws(() => parseLocation(bad), ValidationError);
  }

  assert.equal(parseFormBoolean("true"), true);
  assert.equal(parseFormBoolean(""), false);
  assert.equal(parseFormBoolean("false"), false);
  for (const bad of ["1", "0", "yes", "on", null]) {
    assert.throws(() => parseFormBoolean(bad), ValidationError);
  }
});

test("mergeTaskUpdate auto-clears startTime when plannedDate is cleared without startTime and validates merged combinations", () => {
  const timedExisting = {
    title: "Việc có giờ",
    notes: "",
    plannedDate: "2026-12-25",
    dueDate: null,
    startTime: "09:00:00",
    durationMinutes: 60,
    travelMinutes: 15,
    remindMinutes: 15,
  };
  const clearedDate = mergeTaskUpdate(timedExisting, { plannedDate: null });
  assert.equal(clearedDate.plannedDate, null);
  assert.equal(clearedDate.startTime, null);
  assert.equal(clearedDate.durationMinutes, 60);

  // Keeping existing timing when only title/notes change.
  const kept = mergeTaskUpdate(timedExisting, { title: "Đổi tên" });
  assert.equal(kept.startTime, "09:00");
  assert.equal(kept.plannedDate, "2026-12-25");

  // Reject clearing duration while startTime remains set.
  assert.throws(() => mergeTaskUpdate(timedExisting, { durationMinutes: null }), ValidationError);

  // Setting startTime on an existing task that already has plannedDate + duration succeeds.
  const untimedReady = { ...timedExisting, startTime: null };
  assert.equal(mergeTaskUpdate(untimedReady, { startTime: "10:00" }).startTime, "10:00");

  // Setting startTime on an inbox task fails.
  const inbox = { ...timedExisting, plannedDate: null, startTime: null, durationMinutes: null };
  assert.throws(() => mergeTaskUpdate(inbox, { startTime: "10:00" }), ValidationError);

  // Legacy task without estimate allows important-only sorting, rejects ordinary edits, succeeds once valid estimate is given.
  assert.equal(mergeTaskUpdate(inbox, { important: true }).durationMinutes, null);
  assert.equal(mergeTaskUpdate(inbox, { important: null }).durationMinutes, null);
  assert.throws(
    () => mergeTaskUpdate(inbox, { notes: "Edited" }),
    (e) => e instanceof ValidationError && e.key === "estimateRequired",
  );
  assert.throws(
    () => mergeTaskUpdate(inbox, { important: true, notes: "Edited" }),
    (e) => e instanceof ValidationError && e.key === "estimateRequired",
  );
  assert.equal(mergeTaskUpdate(inbox, { notes: "Edited", durationMinutes: 45 }).durationMinutes, 45);

  // Legacy odd task keeps its stored value on unrelated edits or unchanged resend, rejects changing to another odd value.
  for (const odd of [25, 900]) {
    const legacyOdd = { ...timedExisting, startTime: null, durationMinutes: odd };
    assert.equal(mergeTaskUpdate(legacyOdd, { notes: "Note" }).durationMinutes, odd);
    assert.equal(mergeTaskUpdate(legacyOdd, { startTime: "10:00", durationMinutes: odd }).durationMinutes, odd);
    assert.throws(
      () => mergeTaskUpdate(legacyOdd, { durationMinutes: 20 }),
      (e) => e instanceof ValidationError && e.key === "estimateStep",
    );
    assert.throws(
      () => mergeTaskUpdate(legacyOdd, { durationMinutes: 800 }),
      (e) => e instanceof ValidationError && e.key === "estimateRange",
    );
    assert.equal(mergeTaskUpdate(legacyOdd, { durationMinutes: 30 }).durationMinutes, 30);
  }
});

test("event form parsing and mergeEventUpdate handle defaults, absent vs empty, and contradictions", () => {
  const minimal = new FormData();
  minimal.set("title", "  Họp nhóm ");
  minimal.set("date", "2026-12-25");
  minimal.set("startTime", "14:00");
  assert.deepEqual(parseAddEventForm(minimal), {
    title: "Họp nhóm",
    location: "",
    date: "2026-12-25",
    startTime: "14:00",
    durationMinutes: EVENT_DURATION_DEFAULT,
    travelMinutes: 0,
    remindMinutes: REMIND_DEFAULT,
    repeatsWeekly: false,
    repeatUntil: null,
  });

  const weekly = new FormData();
  weekly.set("title", "Họp tuần");
  weekly.set("location", "VP");
  weekly.set("date", "2026-12-25");
  weekly.set("startTime", "10:00");
  weekly.set("durationMinutes", "45");
  weekly.set("travelMinutes", "20");
  weekly.set("remindMinutes", "");
  weekly.set("repeatsWeekly", "true");
  weekly.set("repeatUntil", "2026-12-25"); // equal to date is valid
  assert.deepEqual(parseAddEventForm(weekly), {
    title: "Họp tuần",
    location: "VP",
    date: "2026-12-25",
    startTime: "10:00",
    durationMinutes: 45,
    travelMinutes: 20,
    remindMinutes: null,
    repeatsWeekly: true,
    repeatUntil: "2026-12-25",
  });

  // Appointments keep free minutes (1..1440, non-multiples of 15 allowed).
  for (const freeMinutes of ["1", "10", "25", "1440"]) {
    const freeEvent = new FormData();
    freeEvent.set("title", "Quick call");
    freeEvent.set("date", "2026-12-25");
    freeEvent.set("startTime", "10:00");
    freeEvent.set("durationMinutes", freeMinutes);
    assert.equal(parseAddEventForm(freeEvent).durationMinutes, Number(freeMinutes));
  }

  // Invalid add combinations.
  for (const patch of [
    { repeatUntil: "2027-01-01", repeatsWeekly: "" },
    { repeatUntil: "2026-12-24", repeatsWeekly: "true" },
    { durationMinutes: "" },
  ]) {
    const f = new FormData();
    f.set("title", "Họp");
    f.set("date", "2026-12-25");
    f.set("startTime", "10:00");
    for (const [k, v] of Object.entries(patch)) f.set(k, v);
    assert.throws(() => parseAddEventForm(f), ValidationError);
  }

  // Absent vs empty on update.
  const updEmpty = new FormData();
  assert.throws(() => parseUpdateEventForm(updEmpty), ValidationError);

  const updContradict = new FormData();
  updContradict.set("repeatsWeekly", "");
  updContradict.set("repeatUntil", "2027-01-01");
  assert.throws(() => parseUpdateEventForm(updContradict), ValidationError);

  const updOff = new FormData();
  updOff.set("repeatsWeekly", "");
  const existing = {
    title: "Họp tuần",
    location: "VP",
    date: "2026-12-25",
    startTime: "10:00:00",
    durationMinutes: 60,
    travelMinutes: 0,
    remindMinutes: 15,
    repeatsWeekly: true,
    repeatUntil: "2027-01-15",
  };
  const turnedOff = mergeEventUpdate(existing, parseUpdateEventForm(updOff));
  assert.equal(turnedOff.repeatsWeekly, false);
  assert.equal(turnedOff.repeatUntil, null);

  // Moving date past existing repeatUntil is rejected.
  assert.throws(() => mergeEventUpdate(existing, { date: "2027-01-16" }), ValidationError);
  // Setting repeatUntil before existing date is rejected.
  assert.throws(() => mergeEventUpdate(existing, { repeatUntil: "2026-12-24" }), ValidationError);
});

test("parseAddTaskForm and parseAddEventForm accept optional client id and reject invalid ids (Amendment 4)", () => {
  const validId = "550e8400-e29b-41d4-a716-446655440000";

  const taskWithoutId = new FormData();
  taskWithoutId.set("title", "Việc");
  taskWithoutId.set("durationMinutes", "30");
  assert.equal("id" in parseAddTaskForm(taskWithoutId), false);

  const taskEmptyId = new FormData();
  taskEmptyId.set("title", "Việc");
  taskEmptyId.set("durationMinutes", "30");
  taskEmptyId.set("id", "");
  assert.equal("id" in parseAddTaskForm(taskEmptyId), false);

  const taskWithId = new FormData();
  taskWithId.set("title", "Việc");
  taskWithId.set("durationMinutes", "30");
  taskWithId.set("id", validId);
  assert.equal(parseAddTaskForm(taskWithId).id, validId);

  const badTaskId = new FormData();
  badTaskId.set("title", "Việc");
  badTaskId.set("id", "not-a-uuid");
  assert.throws(() => parseAddTaskForm(badTaskId), ValidationError);

  const blobTaskId = new FormData();
  blobTaskId.set("title", "Việc");
  blobTaskId.set("id", new Blob(["x"]), "id.txt");
  assert.throws(() => parseAddTaskForm(blobTaskId), ValidationError);

  const eventWithoutId = new FormData();
  eventWithoutId.set("title", "Họp");
  eventWithoutId.set("date", "2026-12-25");
  eventWithoutId.set("startTime", "10:00");
  assert.equal("id" in parseAddEventForm(eventWithoutId), false);

  const eventEmptyId = new FormData();
  eventEmptyId.set("title", "Họp");
  eventEmptyId.set("date", "2026-12-25");
  eventEmptyId.set("startTime", "10:00");
  eventEmptyId.set("id", "");
  assert.equal("id" in parseAddEventForm(eventEmptyId), false);

  const eventWithId = new FormData();
  eventWithId.set("title", "Họp");
  eventWithId.set("date", "2026-12-25");
  eventWithId.set("startTime", "10:00");
  eventWithId.set("id", validId);
  assert.equal(parseAddEventForm(eventWithId).id, validId);

  const badEventId = new FormData();
  badEventId.set("title", "Họp");
  badEventId.set("date", "2026-12-25");
  badEventId.set("startTime", "10:00");
  badEventId.set("id", "not-a-uuid");
  assert.throws(() => parseAddEventForm(badEventId), ValidationError);

  const blobEventId = new FormData();
  blobEventId.set("title", "Họp");
  blobEventId.set("date", "2026-12-25");
  blobEventId.set("startTime", "10:00");
  blobEventId.set("id", new Blob(["x"]), "id.txt");
  assert.throws(() => parseAddEventForm(blobEventId), ValidationError);
});

test("runDataAction returns typed data on success and redacts errors", async () => {
  const ok = await runDataAction({
    parse: () => "2026-12",
    getUser: async () => ({ id: "u1" }),
    run: async (_user, month) => ({ [`${month}-01`]: 2 }),
    fallbackError: ACTION_ERROR.load,
  });
  assert.deepEqual(ok, { ok: true, data: { "2026-12-01": 2 } });

  const invalid = await runDataAction({
    parse: () => {
      throw new ValidationError("monthInvalid");
    },
    getUser: async () => ({ id: "u1" }),
    run: async () => ({}),
    fallbackError: ACTION_ERROR.load,
  });
  assert.deepEqual(invalid, { ok: false, code: "invalid", error: "monthInvalid" });

  const unauth = await runDataAction({
    parse: () => "2026-12",
    getUser: async () => undefined,
    run: async () => ({}),
    fallbackError: ACTION_ERROR.load,
  });
  assert.deepEqual(unauth, { ok: false, code: "unauthenticated", error: ACTION_ERROR.sessionExpired });

  const failed = await runDataAction({
    parse: () => "2026-12",
    getUser: async () => ({ id: "u1" }),
    run: async () => {
      throw new Error("SECRET_LOCATION_7788");
    },
    fallbackError: ACTION_ERROR.load,
  });
  assert.deepEqual(failed, { ok: false, code: "error", error: ACTION_ERROR.load });
  assert.equal(JSON.stringify(failed).includes("SECRET_LOCATION_7788"), false);
});

test("runTaskAction handles validation, auth, database, not-found, and success paths", async () => {
  {
    let calls = 0;
    const result = await runTaskAction({
      parse: () => {
        throw new ValidationError("titleRequired");
      },
      getUser: async () => {
        calls++;
        return { id: "u1" };
      },
      mutate: async () => {
        calls++;
        return true;
      },
      onSuccess: () => {
        calls++;
      },
      fallbackError: ACTION_ERROR.save,
    });
    assert.deepEqual(result, { ok: false, code: "invalid", error: "titleRequired" });
    assert.equal(calls, 0);
  }

  {
    let calls = 0;
    const result = await runTaskAction({
      parse: () => "input",
      getUser: async () => undefined,
      mutate: async () => {
        calls++;
        return true;
      },
      onSuccess: () => {
        calls++;
      },
      fallbackError: ACTION_ERROR.save,
      sessionError: ACTION_ERROR.sessionExpiredWithDraft,
    });
    assert.deepEqual(result, { ok: false, code: "unauthenticated", error: ACTION_ERROR.sessionExpiredWithDraft });
    assert.equal(calls, 0);
  }

  for (const authError of [
    Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
    Object.assign(new Error("Unauthorized"), { status: "UNAUTHORIZED" }),
  ]) {
    let calls = 0;
    const result = await runTaskAction({
      parse: () => "input",
      getUser: async () => {
        throw authError;
      },
      mutate: async () => {
        calls++;
        return true;
      },
      onSuccess: () => {
        calls++;
      },
      fallbackError: ACTION_ERROR.save,
      sessionError: ACTION_ERROR.sessionExpiredWithDraft,
    });
    assert.deepEqual(result, { ok: false, code: "unauthenticated", error: ACTION_ERROR.sessionExpiredWithDraft });
    assert.equal(calls, 0);
  }

  {
    let calls = 0;
    let logged: unknown;
    const result = await runTaskAction({
      parse: () => "input",
      getUser: async () => {
        throw Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5547"), { statusCode: 500 });
      },
      mutate: async () => {
        calls++;
        return true;
      },
      onSuccess: () => {
        calls++;
      },
      onError: (error) => {
        logged = error;
      },
      fallbackError: ACTION_ERROR.save,
      sessionError: ACTION_ERROR.sessionExpiredWithDraft,
    });
    assert.deepEqual(result, { ok: false, code: "error", error: ACTION_ERROR.save });
    assert.equal(JSON.stringify(result).includes("ECONNREFUSED"), false);
    assert.equal(calls, 0);
    assert.ok(logged instanceof Error);
  }

  {
    let onSuccessCalls = 0;
    const result = await runTaskAction({
      parse: () => "input",
      getUser: async () => ({ id: "u1" }),
      mutate: async () => {
        throw new Error('invalid input syntax for type uuid: "bad"');
      },
      onSuccess: () => {
        onSuccessCalls++;
      },
      fallbackError: ACTION_ERROR.update,
    });
    assert.deepEqual(result, { ok: false, code: "error", error: ACTION_ERROR.update });
    assert.equal(JSON.stringify(result).includes("uuid"), false);
    assert.equal(onSuccessCalls, 0);
  }

  {
    let onSuccessCalls = 0;
    const result = await runTaskAction({
      parse: () => "input",
      getUser: async () => ({ id: "u1" }),
      mutate: async () => false,
      onSuccess: () => {
        onSuccessCalls++;
      },
      fallbackError: ACTION_ERROR.delete,
    });
    assert.deepEqual(result, { ok: false, code: "not_found", error: ACTION_ERROR.notFound });
    assert.equal(onSuccessCalls, 0);
  }

  {
    let onSuccessCalls = 0;
    let received: [unknown, unknown] | undefined;
    const result = await runTaskAction({
      parse: () => ({ id: "t1" }),
      getUser: async () => ({ id: "u1" }),
      mutate: async (user, input) => {
        received = [user, input];
        return true;
      },
      onSuccess: () => {
        onSuccessCalls++;
      },
      fallbackError: ACTION_ERROR.save,
    });
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(received, [{ id: "u1" }, { id: "t1" }]);
    assert.equal(onSuccessCalls, 1);
  }
});

test("callTaskAction returns valid results and catches rejected promises safely", async () => {
  assert.deepEqual(await callTaskAction(async () => ({ ok: true }), ACTION_ERROR.save), { ok: true });
  const invalid = { ok: false as const, code: "invalid" as const, error: "dataInvalid" as const };
  assert.deepEqual(await callTaskAction(async () => invalid, ACTION_ERROR.save), invalid);
  const failed = await callTaskAction(async () => {
    throw new Error("Failed to fetch internal stack");
  }, ACTION_ERROR.save);
  assert.deepEqual(failed, { ok: false, code: "error", error: ACTION_ERROR.save });
  assert.equal(JSON.stringify(failed).includes("internal stack"), false);
});

test("formatLogError logs context, error names, and code without leaking messages or parameters", () => {
  const drizzleError = Object.assign(
    new Error('Failed query: insert into "tasks" values ($1, $2)\nparams: CANARY_SECRET_TITLE_8472,CANARY_SECRET_NOTES_9911'),
    {
      name: "DrizzleQueryError",
      query: 'insert into "tasks" values ($1, $2)',
      params: ["CANARY_SECRET_TITLE_8472", "CANARY_SECRET_NOTES_9911"],
      cause: Object.assign(new Error("insert or update on table violates foreign key constraint"), {
        name: "error",
        code: "23503",
        detail: "Key (title)=(CANARY_SECRET_TITLE_8472) is not present",
      }),
    },
  );
  const formatted = formatLogError("addTask", drizzleError);
  assert.ok(formatted.includes("[addTask]"));
  assert.ok(formatted.includes("DrizzleQueryError"));
  assert.ok(formatted.includes("code=23503"));
  for (const secret of ["CANARY_SECRET_TITLE_8472", "CANARY_SECRET_NOTES_9911", "Failed query", "Key ("]) {
    assert.equal(formatted.includes(secret), false);
  }

  const nestedError = Object.assign(new Error("Session lookup failed for SECRET_SESSION_TOKEN"), {
    name: "APIError",
    cause: Object.assign(new Error("Failed query SECRET_SESSION_TOKEN"), {
      name: "DrizzleQueryError",
      params: ["SECRET_SESSION_TOKEN"],
      cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
    }),
  });
  const nestedFormatted = formatLogError("updateTask", nestedError);
  assert.ok(nestedFormatted.includes("[updateTask]"));
  assert.ok(nestedFormatted.includes("APIError"));
  assert.ok(nestedFormatted.includes("code=ECONNREFUSED"));
  assert.equal(nestedFormatted.includes("SECRET_SESSION_TOKEN"), false);

  class DatabaseError extends Error {}
  const poolError = Object.assign(new DatabaseError("terminating connection due to administrator command"), {
    name: "error",
    code: "57P01",
  });
  const poolFormatted = formatLogError("db.pool", poolError);
  assert.ok(poolFormatted.includes("[db.pool]"));
  assert.ok(poolFormatted.includes("DatabaseError"));
  assert.ok(poolFormatted.includes("code=57P01"));
  assert.equal(poolFormatted.includes("terminating connection"), false);

  const eventError = Object.assign(
    new Error('Failed query: insert into "events" values ($1, $2)\nparams: CANARY_EVENT_TITLE,CANARY_SECRET_LOCATION'),
    {
      name: "DrizzleQueryError",
      params: ["CANARY_EVENT_TITLE", "CANARY_SECRET_LOCATION"],
      cause: Object.assign(new Error("check constraint violated"), {
        name: "error",
        code: "23514",
        detail: "Key (location)=(CANARY_SECRET_LOCATION)",
      }),
    },
  );
  const eventFormatted = formatLogError("addEvent", eventError);
  assert.ok(eventFormatted.includes("[addEvent]"));
  assert.ok(eventFormatted.includes("code=23514"));
  assert.equal(eventFormatted.includes("CANARY_EVENT_TITLE"), false);
  assert.equal(eventFormatted.includes("CANARY_SECRET_LOCATION"), false);

  assert.equal(formatLogError("addTask", "RAW_SECRET_TEXT"), "[addTask] string");
});

test("groupTasks lets the planned day win over the deadline", () => {
  const t = (id: string, plannedDate: string | null, dueDate: string | null, completedAt: Date | null = null) =>
    ({ id, plannedDate, dueDate, completedAt });
  const groups = groupTasks([
    t("inbox", null, null),
    t("missed", "2026-12-24", null),
    t("late", null, "2026-12-24"),
    t("planned", "2026-12-25", "2026-12-20"),
    t("due", null, "2026-12-25"),
    t("moved", "2026-12-26", "2026-12-25"),
    t("done", "2026-12-24", null, new Date()),
  ], "2026-12-25");
  const ids = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.map((x) => x.id)]));
  assert.deepEqual(ids, { overdue: ["missed", "late"], today: ["planned", "due"], upcoming: ["moved"], done: ["done"] });
});
