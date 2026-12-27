import { formatMinutesOfDay, MINUTES_PER_DAY, timeToMinutes } from "./schedule.ts";

const STEP = 15, MAX = 720;

/**
 * Only start and duration are stored. A new end changes the duration in the steps tasks allow,
 * or moves the start when there is no start yet.
 */
export function applyEndTime(end: string, start: string, minutes: number):
  { startTime: string } | { minutes: number; rounded: boolean } | null {
  if (!start) return minutes > 0 ? { startTime: formatMinutesOfDay(timeToMinutes(end) - minutes).time } : null;
  const length = (timeToMinutes(end) - timeToMinutes(start) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  if (!length || length > MAX) return null;
  const rounded = Math.max(STEP, Math.round(length / STEP) * STEP);
  return { minutes: rounded, rounded: rounded !== length };
}
