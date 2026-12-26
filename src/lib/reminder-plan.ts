import {
  addDays,
  formatMinutesOfDay,
  normalizeTime,
  occursOnDate,
  reminderAt,
  timeToMinutes,
  type TimedEntry,
  vietnamInstant,
} from "./schedule.ts";
import { localDate } from "./tasks.ts";
import { formatDuration } from "./i18n/format.ts";
import { messagesFor } from "./i18n/messages.ts";
import type { Locale } from "./i18n/locale.ts";

export const OPEN_PLAN_INTERVAL_MS = 3 * 3600000;

export type ReminderMessage =
  { kind: "task" | "event"; id: string; date: string; at: string } | { kind: "review"; date: string; at: string };

type Settings = { enabled: boolean; reviewTime: string };

export function reminderKey(message: ReminderMessage): string {
  const id = message.kind === "review" ? "" : message.id;
  return [message.kind, id, message.date, message.at].join(":");
}

function itemMessage(entry: TimedEntry): ReminderMessage | null {
  const { kind, date } = entry;
  if (entry.done) return null;
  if (entry.kind === "task") {
    if (entry.task.completedAt || entry.task.plannedDate !== date) return null;
  } else if (!occursOnDate(entry.event, date)) return null;

  const item = entry.kind === "task" ? entry.task : entry.event;
  if (item.deletedAt || !item.startTime) return null;
  const at = reminderAt(date, item.startTime, item.travelMinutes, item.remindMinutes);
  return at && { kind, id: item.id, date, at: at.toISOString() };
}

function reviewMessage(date: string, settings: Settings): ReminderMessage {
  const at = vietnamInstant(date, timeToMinutes(settings.reviewTime));
  return { kind: "review", date, at: at.toISOString() };
}

// Callers expand weekly events and omit cancelled occurrences before planning.
export function planReminders(entries: TimedEntry[], settings: Settings, from: Date, to: Date): ReminderMessage[] {
  if (!settings.enabled || from >= to) return [];
  const messages: ReminderMessage[] = [];
  const start = from.toISOString();
  const end = to.toISOString();
  function include(message: ReminderMessage | null) {
    if (message && message.at >= start && message.at < end) messages.push(message);
  }
  for (const entry of entries) include(itemMessage(entry));
  const last = localDate(to);
  for (let date = localDate(from); date <= last; date = addDays(date, 1)) include(reviewMessage(date, settings));
  return messages.sort((a, b) => a.at.localeCompare(b.at));
}

export function isCurrent(message: ReminderMessage, entry: TimedEntry | null, settings: Settings): boolean {
  if (!settings.enabled) return false;
  const current = message.kind === "review" ? reviewMessage(message.date, settings) : entry && itemMessage(entry);
  return current !== null && reminderKey(current) === reminderKey(message);
}

function shorten(value: string, limit: number) {
  const chars = Array.from(value);
  return chars.length <= limit ? value : chars.slice(0, limit - 1).join("") + "…";
}

export function reminderText(message: ReminderMessage, entry: TimedEntry | null, locale: Locale = "en") {
  const m = messagesFor(locale).reminder;
  if (message.kind === "review") return { title: m.review, body: "", url: "/review" };

  const item = entry?.kind === "task" ? entry.task : entry?.event;
  if (!item?.startTime || item.remindMinutes === null) throw Error("Missing reminder item");
  const start = normalizeTime(item.startTime);
  const travel = item.travelMinutes;
  const leave = formatMinutesOfDay(timeToMinutes(start) - travel).time;
  const title = travel ? m.leaveTitle(leave, item.title) : m.title(start, item.title);
  const location = entry?.kind === "event" ? entry.event.location.trim() : "";
  const body = travel
    ? m.travel(start, formatDuration(travel, locale), location)
    : "";
  return { title: shorten(title, 80), body: shorten(body, 160), url: "/?date=" + message.date };
}

export function deliveryText(message: ReminderMessage, entry: TimedEntry | null, now: Date, locale: Locale = "en") {
  const scheduled = Date.parse(message.at);
  if (+now < scheduled) return null;
  let cutoff: Date;
  if (message.kind === "review") {
    cutoff = vietnamInstant(message.date, 180);
    if (+cutoff <= scheduled) cutoff.setUTCDate(cutoff.getUTCDate() + 1);
    if (now >= cutoff) return null;
  } else {
    const item = entry?.kind === "task" ? entry.task : entry?.event;
    if (!item?.startTime) return null;
    cutoff = vietnamInstant(message.date, timeToMinutes(item.startTime) + 5);
    if (now > cutoff) return null;
  }
  const ttl = Math.max(60, Math.ceil((+cutoff - +now) / 1000));
  return { ...reminderText(message, entry, locale), ttl };
}
