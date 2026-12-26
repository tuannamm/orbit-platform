import { messagesFor } from "./messages.ts";
import type { Locale } from "./locale.ts";

export const TIME_ZONE = "Asia/Ho_Chi_Minh";
const localeTag = (locale: Locale) => locale === "vi" ? "vi-VN" : "en-GB";
function dateValue(iso: string) { return new Date(`${iso}T00:00:00+07:00`); }
function validDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith("0000-")) return false;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(+date) && date.toISOString().startsWith(iso);
}
export function vietnamDate(at = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
export function formatTime(at: Date | string, locale: Locale = "en"): string {
  if (typeof at === "string" && /^\d{2}:\d{2}(?::\d{2})?$/.test(at)) return at.slice(0, 5);
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
}
export function formatTimestamp(at: Date, locale: Locale = "en"): string {
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(at);
}
export function formatDayMonth(iso: string, locale: Locale = "en"): string {
  if (!validDate(iso)) return "";
  if (locale === "vi") return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: TIME_ZONE, day: "numeric", month: "long" }).format(dateValue(iso));
}
export function formatShortTaskDate(iso: string, today: string = vietnamDate(), locale: Locale = "en"): string {
  if (!validDate(iso)) return "";
  const showYear = iso.slice(0, 4) !== today.slice(0, 4);
  if (locale === "vi") return formatDayMonth(iso, locale) + (showYear ? `/${iso.slice(0, 4)}` : "");
  return new Intl.DateTimeFormat(localeTag(locale), { timeZone: TIME_ZONE, day: "numeric", month: "long", ...(showYear && { year: "numeric" }) }).format(dateValue(iso));
}
export function formatCompactDate(iso: string | null, locale: Locale = "en", today = vietnamDate()): string {
  if (!iso || !validDate(iso)) return messagesFor(locale).dates.notSelected;
  const weekday = messagesFor(locale).dates.weekdaysShort[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  const year = iso.slice(0, 4) !== today.slice(0, 4);
  if (locale === "vi") return `${weekday}, ${formatDayMonth(iso, locale)}${year ? `/${iso.slice(0, 4)}` : ""}`;
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "numeric", month: "short", ...(year && { year: "numeric" }) }).format(dateValue(iso));
  return `${weekday}, ${date}`;
}
export function formatMonthLabel(month: string, locale: Locale = "en"): string {
  const [year, number] = month.split("-").map(Number);
  return messagesFor(locale).dates.month(number, year);
}
export function formatFullDateAria(iso: string, today: string, count?: number, countsUnavailable?: boolean, locale: Locale = "en"): string {
  if (!validDate(iso)) return "";
  const date = dateValue(iso), m = messagesFor(locale);
  const weekday = m.dates.weekdaysFull[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  const month = locale === "vi" ? String(Number(iso.slice(5, 7))) : new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: TIME_ZONE }).format(date);
  const parts = [m.dates.fullAria(weekday, Number(iso.slice(8)), month, Number(iso.slice(0, 4)))];
  if (iso === today) parts.push(m.dates.today);
  if (!countsUnavailable && typeof count === "number") parts.push(count > 0 ? m.common.scheduledItems(count) : m.dates.noItems);
  return parts.join(", ");
}
export function formatDuration(minutes: number, locale: Locale = "en"): string {
  const m = messagesFor(locale).common;
  if (minutes <= 0) return m.minutes(0);
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours === 0 ? m.minutes(rest) : rest === 0 ? m.hours(hours) : m.duration(hours, rest);
}
export function formatScheduledDuration(minutes: number, locale: Locale = "en", style: "short" | "compact" | "long" = "short"): string {
  return minutes % 15 === 0 ? formatHours(minutes, locale, style) : formatDuration(minutes, locale);
}
export function formatCountdown(target: string, now: number, until: "leave" | "start", locale: Locale = "en"): string {
  const diff = Date.parse(target) - now;
  if (!Number.isFinite(diff)) return "";
  const minutes = Math.ceil(diff / 60000), m = messagesFor(locale);
  if (minutes <= 0) return until === "leave" ? m.dates.leaveNow : m.dates.starting;
  return m.common.countdown(formatDuration(minutes, locale));
}
export function calendarHeading(from: string, to: string, today: string, view: "week" | "month", locale: Locale = "en", short = false): string {
  const [year, month, day] = from.split("-").map(Number);
  const [endYear, endMonth, endDay] = to.split("-").map(Number);
  const currentYear = Number(today.slice(0, 4));
  const suffix = (value: number) => value === currentYear ? "" : `, ${value}`;
  const monthName = (date: string) => new Intl.DateTimeFormat("en-GB", { month: short ? "short" : "long", timeZone: TIME_ZONE }).format(dateValue(date));
  if (locale === "vi") {
    const m = messagesFor(locale).calendarLayout;
    if (view === "month") return m.month(month, suffix(year));
    if (short) {
      if (year === endYear && month === endMonth) return `${day}–${endDay}/${month}${suffix(year)}`;
      return `${day}/${month}${year !== endYear ? `/${year}` : ""}–${endDay}/${endMonth}${suffix(endYear)}`;
    }
    if (year === endYear && month === endMonth) return m.sameMonthRange(day, endDay, month, suffix(year));
    return m.dateRange(day, month, year !== endYear ? suffix(year) : "", endDay, endMonth, suffix(endYear));
  }
  if (view === "month") return `${monthName(from)}${suffix(year)}`;
  if (year === endYear && month === endMonth) return `${day} – ${endDay} ${monthName(from)}${suffix(year)}`;
  // Both years are essential for ranges that cross New Year, including the current year.
  const firstYear = year !== endYear ? `, ${year}` : "";
  const lastYear = year !== endYear ? `, ${endYear}` : suffix(endYear);
  return `${day} ${monthName(from)}${firstYear} – ${endDay} ${monthName(to)}${lastYear}`;
}

export function formatCalendarDayHeading(iso: string, today: string, locale: Locale = "en"): string {
  if (!validDate(iso)) return "";
  const m = messagesFor(locale);
  const weekday = iso === today ? m.calendarView.today : m.dates.weekdaysFull[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  const datePart = formatShortTaskDate(iso, today, locale);
  return `${weekday}, ${datePart}`;
}

export function formatHours(minutes: number, locale: Locale = "en", style: "short" | "compact" | "long" = "short"): string {
  const m = messagesFor(locale).estimate;
  const hundredths = Math.round((Math.max(0, minutes) * 100) / 60);
  const whole = Math.floor(hundredths / 100);
  const frac = hundredths % 100;
  const sep = locale === "vi" ? "," : ".";
  const value = frac === 0 ? String(whole) : `${whole}${sep}${String(frac).padStart(2, "0").replace(/0$/, "")}`;
  if (style === "compact") return m.compact(value);
  if (style === "long") return m.long(value, hundredths === 100);
  return m.short(value);
}

export function formatDateCompact(iso: string, today: string = vietnamDate(), locale: Locale = "en"): string {
  if (!validDate(iso)) return "";
  if (locale === "vi") return formatShortTaskDate(iso, today, locale);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, day: "numeric", month: "short",
    ...(iso.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  }).format(dateValue(iso));
}

export function formatDayHeading(iso: string, today: string, locale: Locale): string {
  if (!validDate(iso)) return "";
  if (locale === "en") return formatShortTaskDate(iso, today, "en");
  const heading = messagesFor(locale).dayView.dayMonth(Number(iso.slice(8)), Number(iso.slice(5, 7)));
  return heading + (iso.slice(0, 4) !== today.slice(0, 4) ? `, ${iso.slice(0, 4)}` : "");
}
