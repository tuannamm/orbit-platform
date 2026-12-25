import type { Task } from "../db/schema.ts";

// shortcut: one timezone for everyone, move to a user setting when other people can sign up.
export const TIME_ZONE = "Asia/Ho_Chi_Minh";

export const TITLE_MAX = 500;
export const LOCATION_MAX = 500;
export const NOTES_MAX = 10_000;
export const DURATION_MIN = 1;
export const DURATION_MAX = 1440;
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
  | { ok: false; code: ActionErrorCode; error: string };

export const ACTION_ERROR = {
  save: "Chưa lưu được. Kiểm tra kết nối rồi thử lại.",
  update: "Chưa cập nhật được. Kiểm tra kết nối rồi thử lại.",
  delete: "Chưa xóa được. Kiểm tra kết nối rồi thử lại.",
  load: "Chưa tải được dữ liệu. Kiểm tra kết nối rồi thử lại.",
  sessionExpired: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  sessionExpiredWithDraft: "Phiên đăng nhập đã hết hạn. Hãy sao chép nội dung rồi đăng nhập lại.",
  notFound: "Không tìm thấy việc này.",
  eventNotFound: "Không tìm thấy lịch hẹn này.",
} as const;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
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
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new ValidationError("Mã danh mục không hợp lệ.");
  return value.toLowerCase();
}

export function parseTaskId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("Mã việc không hợp lệ.");
  }
  return value;
}

export function parseEventId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("Mã lịch hẹn không hợp lệ.");
  }
  return value;
}

export function parseDone(value: unknown): boolean {
  if (typeof value !== "boolean") {
    throw new ValidationError("Trạng thái hoàn thành không hợp lệ.");
  }
  return value;
}

export function parseFormData(value: unknown): FormData {
  if (!(value instanceof FormData)) {
    throw new ValidationError("Dữ liệu gửi lên không hợp lệ.");
  }
  return value;
}

export function parseTitle(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("Tên việc không hợp lệ.");
  }
  const title = value.trim();
  if (!title) throw new ValidationError("Tên việc không được để trống.");
  if (title.length > TITLE_MAX) throw new ValidationError(`Tên việc tối đa ${TITLE_MAX} ký tự.`);
  return title;
}

export function parseEventTitle(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("Tên lịch hẹn không hợp lệ.");
  }
  const title = value.trim();
  if (!title) throw new ValidationError("Tên lịch hẹn không được để trống.");
  if (title.length > TITLE_MAX) throw new ValidationError(`Tên lịch hẹn tối đa ${TITLE_MAX} ký tự.`);
  return title;
}

export function parseLocation(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("Địa điểm không hợp lệ.");
  }
  const location = value.trim();
  if (location.length > LOCATION_MAX) throw new ValidationError(`Địa điểm tối đa ${LOCATION_MAX} ký tự.`);
  return location;
}

export function parseNotes(value: unknown): string {
  if (typeof value !== "string" || value.includes("\0")) {
    throw new ValidationError("Ghi chú không hợp lệ.");
  }
  if (value.length > NOTES_MAX) throw new ValidationError("Ghi chú tối đa 10.000 ký tự.");
  return value;
}

export function parseDate(value: unknown): string | null {
  if (value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000-")) {
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)) return value;
  }
  throw new ValidationError("Ngày không hợp lệ.");
}

export function parseRequiredDate(value: unknown): string {
  const date = parseDate(value);
  if (!date) throw new ValidationError("Ngày không được để trống.");
  return date;
}

export function parseMonth(value: unknown): string {
  if (typeof value === "string" && MONTH_RE.test(value) && !value.startsWith("0000-")) {
    return value;
  }
  throw new ValidationError("Tháng không hợp lệ.");
}

export function parseTime(value: unknown): string | null {
  if (value === "") return null;
  if (typeof value === "string") {
    const match = TIME_RE.exec(value);
    if (match) return `${match[1]}:${match[2]}`;
  }
  throw new ValidationError("Giờ không hợp lệ.");
}

export function parseRequiredTime(value: unknown): string {
  const parsed = parseTime(value);
  if (!parsed) throw new ValidationError("Giờ bắt đầu không được để trống.");
  return parsed;
}

function parseBoundedInt(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "string" || !INTEGER_RE.test(value)) {
    throw new ValidationError(`${label} không hợp lệ.`);
  }
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    throw new ValidationError(`${label} phải từ ${min} đến ${max} phút.`);
  }
  return num;
}

export function parseDuration(value: unknown): number | null {
  if (value === "") return null;
  return parseBoundedInt(value, DURATION_MIN, DURATION_MAX, "Thời lượng");
}

export function parseRequiredDuration(value: unknown): number {
  const parsed = parseDuration(value);
  if (parsed === null) throw new ValidationError("Thời lượng không được để trống.");
  return parsed;
}

export function parseTravel(value: unknown): number {
  if (value === "") return 0;
  return parseBoundedInt(value, TRAVEL_MIN, TRAVEL_MAX, "Thời gian di chuyển");
}

export function parseRemind(value: unknown): number | null {
  if (value === "") return null;
  return parseBoundedInt(value, REMIND_MIN, REMIND_MAX, "Nhắc trước");
}

export function parseFormBoolean(value: unknown): boolean {
  if (value === "true") return true;
  if (value === "" || value === "false") return false;
  throw new ValidationError("Tùy chọn lặp lại không hợp lệ.");
}

export type TaskValues = {
  categoryId?: string | null;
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
      throw new ValidationError("Cần chọn ngày làm khi đặt giờ cho việc.");
    }
    if (values.durationMinutes === null) {
      throw new ValidationError("Cần nhập thời lượng khi đặt giờ cho việc.");
    }
  }
}

function validateEventRepeat(values: Pick<EventValues, "date" | "repeatsWeekly" | "repeatUntil">) {
  if (values.repeatUntil !== null) {
    if (!values.repeatsWeekly) {
      throw new ValidationError("Chỉ đặt ngày kết thúc lặp khi lịch hẹn lặp hằng tuần.");
    }
    if (values.repeatUntil < values.date) {
      throw new ValidationError("Ngày kết thúc lặp không được trước ngày bắt đầu.");
    }
  }
}

export type AddTaskValues = TaskValues & { id?: string };

export type AddEventValues = EventValues & { id?: string };

export function parseAddTaskForm(form: unknown): AddTaskValues {
  const data = parseFormData(form);
  const rawId = data.get("id");
  const id = data.has("id") && rawId !== "" ? parseTaskId(rawId) : undefined;
  const values: TaskValues = {
    ...(data.has("categoryId") && { categoryId: parseCategoryId(data.get("categoryId")) }),
    title: parseTitle(data.get("title")),
    notes: data.has("notes") ? parseNotes(data.get("notes")) : "",
    plannedDate: data.has("plannedDate") ? parseDate(data.get("plannedDate")) : null,
    dueDate: data.has("dueDate") ? parseDate(data.get("dueDate")) : null,
    startTime: data.has("startTime") ? parseTime(data.get("startTime")) : null,
    durationMinutes: data.has("durationMinutes") ? parseDuration(data.get("durationMinutes")) : null,
    travelMinutes: data.has("travelMinutes") ? parseTravel(data.get("travelMinutes")) : 0,
    remindMinutes: data.has("remindMinutes") ? parseRemind(data.get("remindMinutes")) : REMIND_DEFAULT,
  };
  validateTaskTiming(values);
  return id ? { id, ...values } : values;
}

export function parseUpdateTaskForm(form: unknown): TaskPatch {
  const data = parseFormData(form);
  const patch: TaskPatch = {};
  if (data.has("categoryId")) patch.categoryId = parseCategoryId(data.get("categoryId"));
  if (data.has("title")) patch.title = parseTitle(data.get("title"));
  if (data.has("notes")) patch.notes = parseNotes(data.get("notes"));
  if (data.has("plannedDate")) patch.plannedDate = parseDate(data.get("plannedDate"));
  if (data.has("dueDate")) patch.dueDate = parseDate(data.get("dueDate"));
  if (data.has("startTime")) patch.startTime = parseTime(data.get("startTime"));
  if (data.has("durationMinutes")) patch.durationMinutes = parseDuration(data.get("durationMinutes"));
  if (data.has("travelMinutes")) patch.travelMinutes = parseTravel(data.get("travelMinutes"));
  if (data.has("remindMinutes")) patch.remindMinutes = parseRemind(data.get("remindMinutes"));

  if (Object.keys(patch).length === 0) {
    throw new ValidationError("Không có dữ liệu cần cập nhật.");
  }
  if (patch.plannedDate === null && patch.startTime !== undefined && patch.startTime !== null) {
    throw new ValidationError("Cần chọn ngày làm khi đặt giờ cho việc.");
  }
  if (patch.startTime !== undefined && patch.startTime !== null && patch.durationMinutes === null) {
    throw new ValidationError("Cần nhập thời lượng khi đặt giờ cho việc.");
  }
  return patch;
}

export function mergeTaskUpdate(existing: TaskValues, patch: TaskPatch): TaskValues {
  const next: TaskValues = {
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
  return next;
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
    throw new ValidationError("Không có dữ liệu cần cập nhật.");
  }
  if (patch.repeatsWeekly === false && patch.repeatUntil !== undefined && patch.repeatUntil !== null) {
    throw new ValidationError("Chỉ đặt ngày kết thúc lặp khi lịch hẹn lặp hằng tuần.");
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
  fallbackError: string;
  sessionError?: string;
}): Promise<ActionResult<TResult>> {
  const sessionError = options.sessionError ?? ACTION_ERROR.sessionExpired;
  let input: TInput;
  try {
    input = options.parse();
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, code: "invalid", error: error.message };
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
    if (error instanceof ValidationError) return { ok: false, code: "invalid", error: error.message };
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
  fallbackError: string;
  sessionError?: string;
  notFoundError?: string;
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
  fallbackError: string;
  sessionError?: string;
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
  fallback: string,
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
