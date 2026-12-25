export const WEEKDAYS_SHORT_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;
export const WEEKDAYS_FULL_VI = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
] as const;

export const DATE_PICKER_WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_RE.exec(value);
  if (!match || value.startsWith("0000-")) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function resolveActiveDate(raw: string | string[] | undefined, today: string): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  return isValidIsoDate(candidate) ? candidate : today;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number; dayOfWeek: number } {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { year: y, month: m, day: d, dayOfWeek: dt.getUTCDay() };
}

export function toIsoDate(year: number, month: number, day: number): string {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, delta: number): string {
  const { year, month, day } = parseIsoDate(iso);
  return toIsoDate(year, month, day + delta);
}

export function nextMondayIso(fromIso: string): string {
  const { dayOfWeek } = parseIsoDate(fromIso);
  const diff = dayOfWeek === 0 ? 1 : 8 - dayOfWeek;
  return addDaysIso(fromIso, diff);
}

export function monthKeyFromDate(iso: string): string {
  return iso.slice(0, 7);
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const match = MONTH_RE.exec(monthKey);
  if (!match) return monthKey;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `Tháng ${m}, ${y}`;
}

/** Compact label for date fields so 390px inputs never wrap: "T6, 25/12/2026". */
export function formatCompactDate(iso: string | null): string {
  if (!iso || !isValidIsoDate(iso)) return "Chưa chọn";
  const { year, month, day, dayOfWeek } = parseIsoDate(iso);
  return `${WEEKDAYS_SHORT_VI[dayOfWeek]}, ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
}

/** Day/month only, e.g. "25/12". */
export function formatDayMonth(iso: string): string {
  if (!isValidIsoDate(iso)) return "";
  const { month, day } = parseIsoDate(iso);
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
}

/** Quiet date label: "26/12" for the current Vietnam year, "02/01/2027" otherwise. */
export function formatShortTaskDate(iso: string, today: string): string {
  if (!isValidIsoDate(iso)) return "";
  const { year, month, day } = parseIsoDate(iso);
  const currentYear = Number(today.slice(0, 4));
  const dm = `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`;
  return year === currentYear ? dm : `${dm}/${year}`;
}

export function formatFullDateAria(
  iso: string,
  today: string,
  count?: number,
  countsUnavailable?: boolean,
): string {
  const { year, month, day, dayOfWeek } = parseIsoDate(iso);
  const parts = [`${WEEKDAYS_FULL_VI[dayOfWeek]}, ngày ${day} tháng ${month} năm ${year}`];
  if (iso === today) parts.push("hôm nay");
  if (!countsUnavailable && typeof count === "number") {
    parts.push(count > 0 ? `${count} mục đã xếp` : "chưa có mục nào");
  }
  return parts.join(", ");
}

export type CalendarCell = {
  iso: string;
  day: number;
  inMonth: boolean;
  isSunday: boolean;
  isToday: boolean;
};

/** Fixed 6-row (42-cell) Monday-first month grid so changing months never jumps height. */
export function buildMonthGrid(monthKey: string, today: string): CalendarCell[] {
  const [y, m] = monthKey.split("-").map(Number);
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const mondayOffset = (firstDow + 6) % 7;
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const iso = toIsoDate(y, m, 1 - mondayOffset + i);
    const { year, month, day, dayOfWeek } = parseIsoDate(iso);
    cells.push({
      iso,
      day,
      inMonth: year === y && month === m,
      isSunday: dayOfWeek === 0,
      isToday: iso === today,
    });
  }
  return cells;
}

export function formatDurationVi(minutes: number): string {
  if (minutes <= 0) return "0 phút";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} phút`;
  if (m === 0) return `${h} giờ`;
  return `${h} giờ ${m} phút`;
}

export function formatCountdownVi(targetIsoInstant: string, nowMs: number, until: "leave" | "start"): string {
  const diffMs = Date.parse(targetIsoInstant) - nowMs;
  if (Number.isNaN(diffMs)) return "";
  const diffMin = Math.ceil(diffMs / 60_000);
  if (diffMin <= 0) return until === "leave" ? "Đến giờ xuất phát" : "Đang đến giờ";
  if (diffMin < 60) return `Còn ${diffMin} phút`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m === 0 ? `Còn ${h} giờ` : `Còn ${h} giờ ${m} phút`;
}

export function computeLeaveTime(startTime: string, travelMinutes: number): { time: string; previousDay: boolean } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(startTime);
  if (!match || travelMinutes <= 0) return null;
  const total = Number(match[1]) * 60 + Number(match[2]) - travelMinutes;
  const previousDay = total < 0;
  const norm = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, "0");
  const mm = String(norm % 60).padStart(2, "0");
  return { time: `${hh}:${mm}`, previousDay };
}
