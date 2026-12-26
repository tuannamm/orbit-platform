import * as format from "./i18n/format.ts";
import { vi } from "./i18n/vi.ts";
import type { Locale } from "./i18n/locale.ts";

export const WEEKDAYS_SHORT_VI = vi.dates.weekdaysShort;
export const WEEKDAYS_FULL_VI = vi.dates.weekdaysFull;
export const DATE_PICKER_WEEKDAYS = vi.dates.pickerWeekdays;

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

// shortcut: legacy callers default to Vietnamese until each screen passes its account locale.
export function formatMonthLabel(month: string, locale: Locale = "vi") { return format.formatMonthLabel(month, locale); }
/** Compact label for date fields so 390px inputs never wrap: "T6, 25/12/2026". */
export function formatCompactDate(iso: string | null, locale: Locale = "vi", today?: string) { return format.formatCompactDate(iso, locale, today); }
/** Day/month only, e.g. "25/12". */
export function formatDayMonth(iso: string, locale: Locale = "vi") { return format.formatDayMonth(iso, locale); }
/** Quiet date label: "26/12" for the current Vietnam year, "02/01/2027" otherwise. */
export function formatShortTaskDate(iso: string, today: string, locale: Locale = "vi") { return format.formatShortTaskDate(iso, today, locale); }
export function formatFullDateAria(iso: string, today: string, count?: number, countsUnavailable?: boolean, locale: Locale = "vi") { return format.formatFullDateAria(iso, today, count, countsUnavailable, locale); }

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

export function formatDurationVi(minutes: number) { return format.formatDuration(minutes, "vi"); }
export function formatCountdownVi(target: string, now: number, until: "leave" | "start") { return format.formatCountdown(target, now, until, "vi"); }

const ESTIMATE_OPTIONS = Array.from({ length: 48 }, (_, i) => (i + 1) * 15);

// Values outside the 0.25-12 h steps (e.g. legacy stored minutes) stay selectable in sorted place.
export function estimateOptions(...values: string[]): number[] {
  const extra = values
    .filter((value) => /^\d+$/.test(value))
    .map(Number)
    .filter((minutes) => Number.isSafeInteger(minutes) && minutes > 0);
  return [...new Set([...ESTIMATE_OPTIONS, ...extra])].sort((a, b) => a - b);
}

const TRAVEL_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 120, 150, 180];

// Values outside the list (the stored one, and the one selected now) stay selectable in sorted place.
export function travelOptions(...values: string[]): number[] {
  return [...new Set([...TRAVEL_OPTIONS, ...values.map(Number)])].sort((a, b) => a - b);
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
