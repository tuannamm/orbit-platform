import type { Task } from "../db/schema.ts";

// shortcut: one timezone for everyone, move to a user setting when other people can sign up.
export const TIME_ZONE = "Asia/Ho_Chi_Minh";

export const TITLE_MAX = 500;
export const NOTES_MAX = 10_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ActionErrorCode = "invalid" | "unauthenticated" | "not_found" | "error";

export type ActionResult =
  | { ok: true }
  | { ok: false; code: ActionErrorCode; error: string };

export const ACTION_ERROR = {
  save: "Chưa lưu được. Kiểm tra kết nối rồi thử lại.",
  update: "Chưa cập nhật được. Kiểm tra kết nối rồi thử lại.",
  delete: "Chưa xóa được. Kiểm tra kết nối rồi thử lại.",
  sessionExpired: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  sessionExpiredWithDraft: "Phiên đăng nhập đã hết hạn. Hãy sao chép nội dung rồi đăng nhập lại.",
  notFound: "Không tìm thấy việc này.",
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

export function formatDate(date: string) {
  return date.split("-").reverse().join("/");
}

export function parseTaskId(value: unknown): string {
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new ValidationError("Mã việc không hợp lệ.");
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

export function parseAddTaskForm(form: unknown) {
  const data = parseFormData(form);
  return { title: parseTitle(data.get("title")) };
}

export function parseUpdateTaskForm(form: unknown) {
  const data = parseFormData(form);
  return {
    title: parseTitle(data.get("title")),
    notes: parseNotes(data.get("notes")),
    plannedDate: parseDate(data.get("plannedDate")),
    dueDate: parseDate(data.get("dueDate")),
  };
}

function isUnauthorizedError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { statusCode?: unknown; status?: unknown };
  return record.statusCode === 401 || record.status === "UNAUTHORIZED";
}

export async function runTaskAction<TUser, TInput>(options: {
  parse: () => TInput;
  getUser: () => Promise<TUser | null | undefined>;
  mutate: (user: TUser, input: TInput) => Promise<boolean>;
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
  fallbackError: string;
  sessionError?: string;
}): Promise<ActionResult> {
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
    const affected = await options.mutate(user, input);
    if (!affected) return { ok: false, code: "not_found", error: ACTION_ERROR.notFound };
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, code: "invalid", error: error.message };
    options.onError?.(error);
    return { ok: false, code: "error", error: options.fallbackError };
  }

  options.onSuccess?.();
  return { ok: true };
}

export async function callTaskAction(call: () => Promise<ActionResult>, fallback: string): Promise<ActionResult> {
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
