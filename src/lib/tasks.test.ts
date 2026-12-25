import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACTION_ERROR,
  NOTES_MAX,
  TITLE_MAX,
  ValidationError,
  callTaskAction,
  formatLogError,
  groupTasks,
  localDate,
  parseAddTaskForm,
  parseDate,
  parseDone,
  parseNotes,
  parseTaskId,
  parseTitle,
  parseUpdateTaskForm,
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
    (error) => error instanceof ValidationError && error.message === "Tên việc không được để trống.",
  );
  assert.throws(
    () => parseTitle("   "),
    (error) => error instanceof ValidationError && error.message === "Tên việc không được để trống.",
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

test("parseAddTaskForm and parseUpdateTaskForm validate FormData boundaries", () => {
  const addForm = new FormData();
  addForm.set("title", "  Mua sữa ");
  assert.deepEqual(parseAddTaskForm(addForm), { title: "Mua sữa" });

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

  for (const bad of [null, undefined, { title: "Việc" }, "title=Việc"]) {
    assert.throws(() => parseAddTaskForm(bad), ValidationError);
    assert.throws(() => parseUpdateTaskForm(bad), ValidationError);
  }

  for (const field of ["title", "notes", "plannedDate"]) {
    const fileForm = new FormData();
    fileForm.set("title", "Việc");
    fileForm.set("notes", "");
    fileForm.set("plannedDate", "");
    fileForm.set("dueDate", "");
    fileForm.set(field, new Blob(["data"]), "file.txt");
    assert.throws(() => parseUpdateTaskForm(fileForm), ValidationError);
    if (field === "title") assert.throws(() => parseAddTaskForm(fileForm), ValidationError);
  }

  const blankTitleForm = new FormData();
  blankTitleForm.set("title", "   ");
  blankTitleForm.set("notes", "Ghi chú");
  blankTitleForm.set("plannedDate", "");
  blankTitleForm.set("dueDate", "");
  assert.throws(() => parseUpdateTaskForm(blankTitleForm), ValidationError);

  const badDateForm = new FormData();
  badDateForm.set("title", "Việc");
  badDateForm.set("notes", "");
  badDateForm.set("plannedDate", "2026-02-30");
  badDateForm.set("dueDate", "");
  assert.throws(() => parseUpdateTaskForm(badDateForm), ValidationError);

  const missingFieldsForm = new FormData();
  missingFieldsForm.set("title", "Việc");
  assert.throws(() => parseUpdateTaskForm(missingFieldsForm), ValidationError);
});

test("runTaskAction handles validation, auth, database, not-found, and success paths", async () => {
  {
    let calls = 0;
    const result = await runTaskAction({
      parse: () => {
        throw new ValidationError("Tên việc không được để trống.");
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
    assert.deepEqual(result, { ok: false, code: "invalid", error: "Tên việc không được để trống." });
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
  const invalid = { ok: false as const, code: "invalid" as const, error: "Lỗi" };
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
