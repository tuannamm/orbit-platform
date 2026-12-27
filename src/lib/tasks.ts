import { videoSeconds } from "./course.ts";
import type { ErrorKey, ErrorParams } from "./i18n/errors.ts";
export type { ErrorKey } from "./i18n/errors.ts";
import type { Task } from "../db/schema.ts";
import { urgencyOverride } from "./matrix.ts";

// shortcut: one timezone for everyone, move to a user setting when other people can sign up.
export const TIME_ZONE = "Asia/Ho_Chi_Minh";

export const TITLE_MAX = 500;
export const LOCATION_MAX = 500;
export const NOTES_MAX = 10_000;
export const DURATION_MIN = 1;
export const DURATION_MAX = 1440;
export const TASK_ESTIMATE_MIN = 15;
export const TASK_ESTIMATE_MAX = 720;
export const TASK_ESTIMATE_STEP = 15;
export const TASK_ESTIMATE_DEFAULT = 30;
export const TRAVEL_MIN = 0;
export const TRAVEL_MAX = 720;
export const REMIND_MIN = 0;
export const REMIND_MAX = 1440;
export const REMIND_DEFAULT = 15;
export const EVENT_DURATION_DEFAULT = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;
const INTEGER_RE = /^\d+$/;

export type ActionErrorCode = "invalid" | "unauthenticated" | "not_found" | "error";

export type ActionResult<T = undefined> =
  | ([T] extends [undefined] ? { ok: true; reminderWarning?: true } : { ok: true; data: T; reminderWarning?: true })
  | { ok: false; code: ActionErrorCode; error: ErrorKey; params?: ErrorParams };

export const ACTION_ERROR = {
  save: "save",
  update: "update",
  delete: "delete",
  load: "load",
  sessionExpired: "sessionExpired",
  sessionExpiredWithDraft: "sessionExpiredWithDraft",
  notFound: "notFound",
  eventNotFound: "eventNotFound",
} as const;

export class ValidationError extends Error {
  key: ErrorKey;
  params?: ErrorParams;
  constructor(key: ErrorKey, params?: ErrorParams) {
    super(key);
    this.key = key;
    this.params = params;
    this.name = "ValidationError";
  }
}

/** YYYY-MM-DD in the user's timezone. These strings sort and compare correctly. */
export function localDate(at = new Date()) {
  return at.toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
}

export function localTimeMinutes(at = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return hour * 60 + minute;
}

export function formatDate(date: string) {
  return date.split("-").reverse().join("/");
}

export function parseCategoryId(value: unknown): string | null {
  if (value === "" || value === null) return null;
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new ValidationError("categoryIdInvalid");
  return value.toLowerCase();
}

export function parseProjectId(value: unknown): string | null {
  if (value === "" || value === null) return null;
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new ValidationError("projectInvalid");
  return value.toLowerCase();
}

export function parseTaskId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("taskIdInvalid");
  }
  return value;
}

export function parseEventId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("eventIdInvalid");
  }
  return value;
}

export function parseDone(value: unknown): boolean {
  if (typeof value !== "boolean") {
    throw new ValidationError("doneInvalid");
  }
  return value;
}

export function parseFormData(value: unknown): FormData {
  if (!(value instanceof FormData)) {
    throw new ValidationError("formInvalid");
  }
  return value;
}

export function parseTitle(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("titleInvalid");
  }
  const title = value.trim();
  if (!title) throw new ValidationError("titleRequired");
  if (title.length > TITLE_MAX) throw new ValidationError("titleLength");
  return title;
}

export function parseEventTitle(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("eventTitleInvalid");
  }
  const title = value.trim();
  if (!title) throw new ValidationError("eventTitleRequired");
  if (title.length > TITLE_MAX) throw new ValidationError("eventTitleLength");
  return title;
}

export function parseLocation(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("locationInvalid");
  }
  const location = value.trim();
  if (location.length > LOCATION_MAX) throw new ValidationError("locationLength");
  return location;
}

export function parseNotes(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("notesInvalid");
  }
  if (value.length > NOTES_MAX) throw new ValidationError("notesLength");
  return value;
}

export function parseDate(value: unknown): string | null {
  if (value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000-")) {
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)) return value;
  }
  throw new ValidationError("dateInvalid");
}

export function parseRequiredDate(value: unknown): string {
  const date = parseDate(value);
  if (!date) throw new ValidationError("dateRequired");
  return date;
}

export function parseMonth(value: unknown): string {
  if (typeof value === "string" && MONTH_RE.test(value) && !value.startsWith("0000-")) {
    return value;
  }
  throw new ValidationError("monthInvalid");
}

export function parseTime(value: unknown): string | null {
  if (value === "") return null;
  if (typeof value === "string") {
    const match = TIME_RE.exec(value);
    if (match) return `${match[1]}:${match[2]}`;
  }
  throw new ValidationError("timeInvalid");
}

export function parseRequiredTime(value: unknown): string {
  const parsed = parseTime(value);
  if (!parsed) throw new ValidationError("timeRequired");
  return parsed;
}

function parseBoundedInt(value: unknown, min: number, max: number, label: "duration" | "travel" | "remind"): number {
  if (typeof value !== "string" || !INTEGER_RE.test(value)) {
    throw new ValidationError(`${label}Invalid`);
  }
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    throw new ValidationError(`${label}Range`);
  }
  return num;
}

export function parseDuration(value: unknown): number | null {
  if (value === "") return null;
  return parseBoundedInt(value, DURATION_MIN, DURATION_MAX, "duration");
}

export function parseRequiredDuration(value: unknown): number {
  const parsed = parseDuration(value);
  if (parsed === null) throw new ValidationError("durationRequired");
  return parsed;
}

export function isValidTaskEstimate(minutes: number): boolean {
  return (
    Number.isSafeInteger(minutes) &&
    minutes >= TASK_ESTIMATE_MIN &&
    minutes <= TASK_ESTIMATE_MAX &&
    minutes % TASK_ESTIMATE_STEP === 0
  );
}

export function validateTaskEstimate(minutes: number): number {
  if (!Number.isSafeInteger(minutes)) throw new ValidationError("estimateInvalid");
  if (minutes < TASK_ESTIMATE_MIN || minutes > TASK_ESTIMATE_MAX) {
    throw new ValidationError("estimateRange");
  }
  if (minutes % TASK_ESTIMATE_STEP !== 0) {
    throw new ValidationError("estimateStep");
  }
  return minutes;
}

export function parseTaskEstimate(value: unknown): number {
  if (value === "" || value === null || value === undefined) {
    throw new ValidationError("estimateRequired");
  }
  if (typeof value !== "string" || !INTEGER_RE.test(value)) {
    throw new ValidationError("estimateInvalid");
  }
  return validateTaskEstimate(Number(value));
}

export function parseTravel(value: unknown): number {
  if (value === "") return 0;
  return parseBoundedInt(value, TRAVEL_MIN, TRAVEL_MAX, "travel");
}

export function parseRemind(value: unknown): number | null {
  if (value === "") return null;
  return parseBoundedInt(value, REMIND_MIN, REMIND_MAX, "remind");
}

export function parseFormBoolean(value: unknown): boolean {
  if (value === "true") return true;
  if (value === "" || value === "false") return false;
  throw new ValidationError("repeatInvalid");
}

export type TaskValues = {
  videoSeconds?: number | null;
  important?: boolean | null;
  urgent?: boolean | null;
  projectId?: string | null;
  stageId?: string | null;
  categoryId?: string | null;
  repeatsWeekly?: boolean;
  title: string;
  notes: string;
  plannedDate: string | null;
  dueDate: string | null;
  startTime: string | null;
  durationMinutes: number | null;
  travelMinutes: number;
  remindMinutes: number | null;
};

export type TaskPatch = Partial<TaskValues>;

export type EventValues = {
  categoryId?: string | null;
  title: string;
  location: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  travelMinutes: number;
  remindMinutes: number | null;
  repeatsWeekly: boolean;
  repeatUntil: string | null;
};

export type EventPatch = Partial<EventValues>;

function validateTaskTiming(values: Pick<TaskValues, "plannedDate" | "startTime" | "durationMinutes">) {
  if (values.startTime !== null) {
    if (values.plannedDate === null) {
      throw new ValidationError("plannedDateRequired");
    }
    if (values.durationMinutes === null) {
      throw new ValidationError("estimateRequired");
    }
  }
}

function validateEventRepeat(values: Pick<EventValues, "date" | "repeatsWeekly" | "repeatUntil">) {
  if (values.repeatUntil !== null) {
    if (!values.repeatsWeekly) {
      throw new ValidationError("repeatRequiresWeekly");
    }
    if (values.repeatUntil < values.date) {
      throw new ValidationError("repeatEndInvalid");
    }
  }
}

export type AddTaskValues = TaskValues & { id?: string };

export type AddEventValues = EventValues & { id?: string };

function videoTiming(data: FormData) {
  const seconds = videoSeconds(data.get("videoDuration"));
  if (!seconds || data.has("durationMinutes") || data.get("repeatsWeekly") === "true") throw new ValidationError("videoDuration");
  return { videoSeconds: seconds, durationMinutes: Math.ceil(seconds / 60) };
}

export function parseAddTaskForm(form: unknown): AddTaskValues {
  const data = parseFormData(form);
  const rawId = data.get("id");
  const id = data.has("id") && rawId !== "" ? parseTaskId(rawId) : undefined;
  const values: TaskValues = {
    ...(data.has("important") && { important: parsePriority(data.get("important")) }),
    ...(data.has("urgent") && { urgent: parsePriority(data.get("urgent")) }),
    ...(data.has("projectId") && { projectId: parseProjectId(data.get("projectId")) }),
    ...(data.has("stageId") && { stageId: parseProjectId(data.get("stageId")) }),
    ...(data.has("categoryId") && { categoryId: parseCategoryId(data.get("categoryId")) }),
    ...(data.has("repeatsWeekly") && { repeatsWeekly: parseFormBoolean(data.get("repeatsWeekly")) }),
    title: parseTitle(data.get("title")),
    notes: data.has("notes") ? parseNotes(data.get("notes")) : "",
    plannedDate: data.has("plannedDate") ? parseDate(data.get("plannedDate")) : null,
    dueDate: data.has("dueDate") ? parseDate(data.get("dueDate")) : null,
    startTime: data.has("startTime") ? parseTime(data.get("startTime")) : null,
    ...(data.has("videoDuration") ? videoTiming(data) : { durationMinutes: parseTaskEstimate(data.get("durationMinutes")) }),
    travelMinutes: data.has("travelMinutes") ? parseTravel(data.get("travelMinutes")) : 0,
    remindMinutes: data.has("remindMinutes") ? parseRemind(data.get("remindMinutes")) : REMIND_DEFAULT,
  };
  validateTaskTiming(values);
  if (values.repeatsWeekly && values.plannedDate === null) {
    throw new ValidationError("repeatPlannedDateRequired");
  }
  return id ? { id, ...values } : values;
}

export function parseUpdateTaskForm(form: unknown): TaskPatch {
  const data = parseFormData(form);
  const patch: TaskPatch = {};
  if (data.has("important")) patch.important = parsePriority(data.get("important"));
  if (data.has("urgent")) patch.urgent = parsePriority(data.get("urgent"));
  if (data.has("projectId")) patch.projectId = parseProjectId(data.get("projectId"));
  if (data.has("stageId")) patch.stageId = parseProjectId(data.get("stageId"));
  if (data.has("categoryId")) patch.categoryId = parseCategoryId(data.get("categoryId"));
  if (data.has("repeatsWeekly")) patch.repeatsWeekly = parseFormBoolean(data.get("repeatsWeekly"));
  if (data.has("title")) patch.title = parseTitle(data.get("title"));
  if (data.has("notes")) patch.notes = parseNotes(data.get("notes"));
  if (data.has("plannedDate")) patch.plannedDate = parseDate(data.get("plannedDate"));
  if (data.has("dueDate")) patch.dueDate = parseDate(data.get("dueDate"));
  if (data.has("startTime")) patch.startTime = parseTime(data.get("startTime"));
  if (data.has("videoDuration")) Object.assign(patch, videoTiming(data));
  if (data.has("durationMinutes")) patch.durationMinutes = parseTaskEstimate(data.get("durationMinutes"));
  if (data.has("travelMinutes")) patch.travelMinutes = parseTravel(data.get("travelMinutes"));
  if (data.has("remindMinutes")) patch.remindMinutes = parseRemind(data.get("remindMinutes"));

  if (Object.keys(patch).length === 0) {
    throw new ValidationError("patchEmpty");
  }
  if (patch.plannedDate === null && patch.startTime !== undefined && patch.startTime !== null) {
    throw new ValidationError("plannedDateRequired");
  }
  if (patch.repeatsWeekly === true && patch.plannedDate === null) {
    throw new ValidationError("repeatPlannedDateRequired");
  }
  return patch;
}

export function mergeTaskUpdate(existing: TaskValues, patch: TaskPatch, today = localDate()): TaskValues {
  // Matrix sorting and its undo change only importance and urgency, so legacy unestimated tasks stay sortable.
  const explicitPriority = patch.important !== undefined || existing.important != null;
  const isPriorityOnly =
    (patch.important !== undefined || patch.urgent !== undefined) &&
    Object.keys(patch).every((key) => key === "important" || key === "urgent" || patch[key as keyof TaskPatch] === undefined);
  if (patch.durationMinutes !== undefined) {
    if (patch.durationMinutes === null) throw new ValidationError("estimateRequired");
    if (existing.videoSeconds) {
      if (!patch.videoSeconds || Math.ceil(patch.videoSeconds / 60) !== patch.durationMinutes) throw new ValidationError("videoDuration");
    } else {
      if (patch.videoSeconds) throw new ValidationError("videoDuration");
      validateTaskEstimate(patch.durationMinutes);
    }
  }
  const next: TaskValues = {
    ...(patch.videoSeconds && { videoSeconds: patch.videoSeconds }),
    ...(patch.important !== undefined && { important: patch.important }),
    ...(patch.urgent !== undefined && { urgent: explicitPriority ? patch.urgent
      : urgencyOverride(patch.urgent, patch.dueDate !== undefined ? patch.dueDate : existing.dueDate, today) }),
    ...(patch.categoryId !== undefined && { categoryId: patch.categoryId }),
    title: patch.title ?? existing.title,
    notes: patch.notes ?? existing.notes,
    plannedDate: patch.plannedDate !== undefined ? patch.plannedDate : existing.plannedDate,
    dueDate: patch.dueDate !== undefined ? patch.dueDate : existing.dueDate,
    startTime:
      patch.startTime !== undefined
        ? patch.startTime
        : existing.startTime === null
          ? null
          : existing.startTime.slice(0, 5),
    durationMinutes: patch.durationMinutes !== undefined ? patch.durationMinutes : existing.durationMinutes,
    travelMinutes: patch.travelMinutes !== undefined ? patch.travelMinutes : existing.travelMinutes,
    remindMinutes: patch.remindMinutes !== undefined ? patch.remindMinutes : existing.remindMinutes,
  };
  if (patch.plannedDate === null && patch.startTime === undefined) {
    next.startTime = null;
  }
  validateTaskTiming(next);
  if (!isPriorityOnly && next.durationMinutes === null) {
    throw new ValidationError("estimateRequired");
  }
  return next;
}

function parsePriority(value: unknown): boolean | null {
  if (value === "") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ValidationError("priorityInvalid");
}

export function parseAddEventForm(form: unknown): AddEventValues {
  const data = parseFormData(form);
  const rawId = data.get("id");
  const id = data.has("id") && rawId !== "" ? parseEventId(rawId) : undefined;
  const values: EventValues = {
    ...(data.has("categoryId") && { categoryId: parseCategoryId(data.get("categoryId")) }),
    title: parseEventTitle(data.get("title")),
    location: data.has("location") ? parseLocation(data.get("location")) : "",
    date: parseRequiredDate(data.get("date")),
    startTime: parseRequiredTime(data.get("startTime")),
    durationMinutes: data.has("durationMinutes") ? parseRequiredDuration(data.get("durationMinutes")) : EVENT_DURATION_DEFAULT,
    travelMinutes: data.has("travelMinutes") ? parseTravel(data.get("travelMinutes")) : 0,
    remindMinutes: data.has("remindMinutes") ? parseRemind(data.get("remindMinutes")) : REMIND_DEFAULT,
    repeatsWeekly: data.has("repeatsWeekly") ? parseFormBoolean(data.get("repeatsWeekly")) : false,
    repeatUntil: data.has("repeatUntil") ? parseDate(data.get("repeatUntil")) : null,
  };
  validateEventRepeat(values);
  return id ? { id, ...values } : values;
}

export function parseUpdateEventForm(form: unknown): EventPatch {
  const data = parseFormData(form);
  const patch: EventPatch = {};
  if (data.has("categoryId")) patch.categoryId = parseCategoryId(data.get("categoryId"));
  if (data.has("title")) patch.title = parseEventTitle(data.get("title"));
  if (data.has("location")) patch.location = parseLocation(data.get("location"));
  if (data.has("date")) patch.date = parseRequiredDate(data.get("date"));
  if (data.has("startTime")) patch.startTime = parseRequiredTime(data.get("startTime"));
  if (data.has("durationMinutes")) patch.durationMinutes = parseRequiredDuration(data.get("durationMinutes"));
  if (data.has("travelMinutes")) patch.travelMinutes = parseTravel(data.get("travelMinutes"));
  if (data.has("remindMinutes")) patch.remindMinutes = parseRemind(data.get("remindMinutes"));
  if (data.has("repeatsWeekly")) patch.repeatsWeekly = parseFormBoolean(data.get("repeatsWeekly"));
  if (data.has("repeatUntil")) patch.repeatUntil = parseDate(data.get("repeatUntil"));

  if (Object.keys(patch).length === 0) {
    throw new ValidationError("patchEmpty");
  }
  if (patch.repeatsWeekly === false && patch.repeatUntil !== undefined && patch.repeatUntil !== null) {
    throw new ValidationError("repeatRequiresWeekly");
  }
  return patch;
}

export function mergeEventUpdate(existing: EventValues, patch: EventPatch): EventValues {
  const next: EventValues = {
    ...(patch.categoryId !== undefined && { categoryId: patch.categoryId }),
    title: patch.title ?? existing.title,
    location: patch.location ?? existing.location,
    date: patch.date ?? existing.date,
    startTime: (patch.startTime ?? existing.startTime).slice(0, 5),
    durationMinutes: patch.durationMinutes ?? existing.durationMinutes,
    travelMinutes: patch.travelMinutes ?? existing.travelMinutes,
    remindMinutes: patch.remindMinutes !== undefined ? patch.remindMinutes : existing.remindMinutes,
    repeatsWeekly: patch.repeatsWeekly ?? existing.repeatsWeekly,
    repeatUntil: patch.repeatUntil !== undefined ? patch.repeatUntil : existing.repeatUntil,
  };
  if (patch.repeatsWeekly === false && patch.repeatUntil === undefined) {
    next.repeatUntil = null;
  }
  validateEventRepeat(next);
  return next;
}

function isUnauthorizedError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { statusCode?: unknown; status?: unknown };
  return record.statusCode === 401 || record.status === "UNAUTHORIZED";
}

async function executeAction<TUser, TInput, TResult>(options: {
  parse: () => TInput;
  getUser: () => Promise<TUser | null | undefined>;
  execute: (user: TUser, input: TInput) => Promise<ActionResult<TResult>>;
  onError?: (error: unknown) => void;
  fallbackError: ErrorKey;
  sessionError?: ErrorKey;
}): Promise<ActionResult<TResult>> {
  const sessionError = options.sessionError ?? ACTION_ERROR.sessionExpired;
  let input: TInput;
  try {
    input = options.parse();
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, code: "invalid", error: error.key, ...(error.params && { params: error.params }) };
    options.onError?.(error);
    return { ok: false, code: "error", error: options.fallbackError };
  }

  let user: TUser | null | undefined;
  try {
    user = await options.getUser();
  } catch (error) {
    if (isUnauthorizedError(error)) return { ok: false, code: "unauthenticated", error: sessionError };
    options.onError?.(error);
    return { ok: false, code: "error", error: options.fallbackError };
  }
  if (!user) return { ok: false, code: "unauthenticated", error: sessionError };

  try {
    return await options.execute(user, input);
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, code: "invalid", error: error.key, ...(error.params && { params: error.params }) };
    options.onError?.(error);
    return { ok: false, code: "error", error: options.fallbackError };
  }
}

export async function runTaskAction<TUser, TInput>(options: {
  parse: () => TInput;
  getUser: () => Promise<TUser | null | undefined>;
  mutate: (user: TUser, input: TInput) => Promise<boolean>;
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
  fallbackError: ErrorKey;
  sessionError?: ErrorKey;
  notFoundError?: ErrorKey;
}): Promise<ActionResult> {
  return executeAction({
    parse: options.parse,
    getUser: options.getUser,
    onError: options.onError,
    fallbackError: options.fallbackError,
    sessionError: options.sessionError,
    execute: async (user, input) => {
      const affected = await options.mutate(user, input);
      if (!affected) {
        return { ok: false, code: "not_found", error: options.notFoundError ?? ACTION_ERROR.notFound };
      }
      options.onSuccess?.();
      return { ok: true };
    },
  });
}

export async function runDataAction<TUser, TInput, TData>(options: {
  parse: () => TInput;
  getUser: () => Promise<TUser | null | undefined>;
  run: (user: TUser, input: TInput) => Promise<TData>;
  onError?: (error: unknown) => void;
  fallbackError: ErrorKey;
  sessionError?: ErrorKey;
}): Promise<ActionResult<TData>> {
  return executeAction({
    parse: options.parse,
    getUser: options.getUser,
    onError: options.onError,
    fallbackError: options.fallbackError,
    sessionError: options.sessionError,
    execute: async (user, input) => {
      const data = await options.run(user, input);
      return { ok: true, data } as ActionResult<TData>;
    },
  });
}

export async function callTaskAction<T = undefined>(
  call: () => Promise<ActionResult<T>>,
  fallback: ErrorKey,
): Promise<ActionResult<T>> {
  try {
    const result = await call();
    if (result && typeof result === "object" && "ok" in result) return result;
    return { ok: false, code: "error", error: fallback };
  } catch {
    return { ok: false, code: "error", error: fallback };
  }
}

function errorTypeName(value: unknown): string {
  if (!(value instanceof Error)) return typeof value;
  const constructorName = value.constructor?.name;
  if (value.name && value.name !== "Error" && value.name !== "error") return value.name;
  return constructorName || value.name || "Error";
}

export function formatLogError(context: string, error: unknown): string {
  const name = errorTypeName(error);
  let code: string | undefined;
  let causeName: string | undefined;
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth++) {
    const record = current as { code?: unknown; cause?: unknown; errors?: unknown };
    if (typeof record.code === "string" && record.code) code = record.code;
    if (depth > 0 && current instanceof Error) causeName = errorTypeName(current);
    current = record.cause ?? (Array.isArray(record.errors) ? record.errors[0] : undefined);
  }
  const parts = [`[${context}]`, name];
  if (causeName && causeName !== name) parts.push(`cause=${causeName}`);
  if (code) parts.push(`code=${code}`);
  return parts.join(" ");
}

type Dates = Pick<Task, "plannedDate" | "dueDate" | "completedAt">;

/** The day you plan to do a task decides its group. The deadline only counts when no day is planned. */
export function groupTasks<T extends Dates>(tasks: T[], today: string) {
  const groups = { overdue: [] as T[], today: [] as T[], upcoming: [] as T[], done: [] as T[] };
  for (const task of tasks) {
    const day = task.plannedDate ?? task.dueDate;
    if (task.completedAt) groups.done.push(task);
    else if (!day) continue;
    else if (day < today) groups.overdue.push(task);
    else if (day === today) groups.today.push(task);
    else groups.upcoming.push(task);
  }
  return groups;
}
