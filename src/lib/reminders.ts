import { resolveLocale } from "./i18n/locale.ts";
import { and, between, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  eventCancellations,
  events,
  pushSubscriptions,
  sentReminders,
  tasks,
  userSettings,
} from "../db/schema.ts";
import { expandEventOccurrences, type TimedEntry } from "./schedule.ts";
import { localDate, runTaskAction, type ActionResult } from "./tasks.ts";
import { OPEN_PLAN_INTERVAL_MS, deliveryText, isCurrent, planReminders, reminderKey } from "./reminder-plan.ts";
import { messageId, publishReminder, publishForSave, type Envelope } from "./qstash.ts";
import { push } from "./push.ts";

type Target = { kind: "task"; id: string } | { kind: "event"; id: string; date?: string }
  | { kind: "tasks"; ids: string[] } | { kind: "review" };

export async function settingsFor(userId: string) {
  const [row] = await db.select({ enabled: userSettings.enabled, reviewTime: userSettings.reviewTime, locale: userSettings.locale }).from(userSettings).where(eq(userSettings.userId, userId));
  return { locale: resolveLocale(row?.locale), enabled: row?.enabled ?? true, reviewTime: row?.reviewTime.slice(0, 5) ?? "22:30" };
}

async function entriesFor(
  userId: string,
  first: string,
  last: string,
  target?: Target,
): Promise<TimedEntry[]> {
  const entries: TimedEntry[] = [];
  if (!target || target.kind === "task" || target.kind === "tasks") {
    const rows = await db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, userId),
          target && (target.kind === "tasks" ? inArray(tasks.id, target.ids) : eq(tasks.id, target.id)),
          between(tasks.plannedDate, first, last),
          isNull(tasks.completedAt),
          isNull(tasks.deletedAt),
          isNotNull(tasks.startTime),
          isNotNull(tasks.remindMinutes),
          // Online lessons never remind, whatever lead time their row still holds.
          isNull(tasks.videoSeconds),
          sql`not exists (select 1 from projects p where p.id = ${tasks.projectId} and p.course)`,
        ),
      );
    for (const task of rows) entries.push({ kind: "task", task, date: task.plannedDate!, done: false });
  }
  if (!target || target.kind === "event") {
    const rows = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.userId, userId),
          target && eq(events.id, target.id),
          isNull(events.deletedAt),
          isNotNull(events.remindMinutes),
          lte(events.date, last),
          or(
            gte(events.date, first),
            and(eq(events.repeatsWeekly, true), or(isNull(events.repeatUntil), gte(events.repeatUntil, first))),
          ),
        ),
      );
    if (!rows.length) return entries;
    const cancelled = await db
      .select()
      .from(eventCancellations)
      .where(
        and(
          inArray(
            eventCancellations.eventId,
            rows.map((e) => e.id),
          ),
          between(eventCancellations.date, first, last),
        ),
      );
    for (const event of rows) {
      const skip = new Set(cancelled.filter((c) => c.eventId === event.id).map((c) => c.date));
      for (const date of expandEventOccurrences(event, first, last, skip))
        entries.push({ kind: "event", event, date, done: false });
    }
  }
  return entries;
}

type Publish = (message: Envelope) => Promise<void>;

export async function scheduleUser(userId: string, now: Date, target?: Target, publish: Publish = publishForSave) {
  try {
    const settings = await settingsFor(userId);
    if (!settings.enabled) return {};
    const devices = await db
      .select({ id: pushSubscriptions.userId })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))
      .limit(1);
    if (!devices.length) return {};
    const end = new Date(+now + 48 * 3600000);
    // Up to 12 hours of travel and 24 hours of lead can precede the occurrence.
    const entries = await entriesFor(userId, localDate(now), localDate(new Date(+end + 36 * 3600000)), target);
    const messages = planReminders(entries, settings, now, end).filter(
      (m) => !target || (target.kind === "review" ? m.kind === "review" : m.kind !== "review" && (!("date" in target) || m.date === target.date)),
    );
    let failed = false;
    const pending = messages.values();
    async function worker() {
      for (const item of pending) {
        try {
          await publish({ ...item, userId });
        } catch {
          failed = true;
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(16, messages.length) }, worker));
    if (failed) return { reminderWarning: true as const };
    return {};
  } catch {
    return { reminderWarning: true as const };
  }
}

export async function planOnOpen(userId: string, now: Date, publish: Publish = publishForSave,
  check?: () => Promise<boolean>): Promise<{ reminderWarning?: true }> {
  // A crashed opener releases its claim after a minute. Only success starts the three-hour interval.
  const claimed = await db.insert(userSettings).values({ userId, openClaimAt: now })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { openClaimAt: now },
      setWhere: and(
        or(isNull(userSettings.lastOpenPlanAt), lte(userSettings.lastOpenPlanAt, new Date(+now - OPEN_PLAN_INTERVAL_MS))),
        or(isNull(userSettings.openClaimAt), lte(userSettings.openClaimAt, new Date(+now - 60000)))),
    }).returning({ id: userSettings.userId });
  if (!claimed.length) {
    const [state] = await db.select({ last: userSettings.lastOpenPlanAt }).from(userSettings)
      .where(eq(userSettings.userId, userId));
    return state?.last && +state.last > +now - OPEN_PLAN_INTERVAL_MS ? {} : { reminderWarning: true };
  }
  const { extendSeriesForUser } = await import("./series.ts");
  let extensionFailed = false;
  try {
    await extendSeriesForUser(userId, now);
  } catch {
    extensionFailed = true;
  }
  const [plan, healthy] = await Promise.all([
    scheduleUser(userId, now, undefined, publish),
    check ? check().then(() => true, () => false) : true,
  ]);
  const failed = extensionFailed || plan.reminderWarning || !healthy;
  await db.update(userSettings).set({openClaimAt:null, lastOpenPlanAt: failed ? null : now})
    .where(and(eq(userSettings.userId,userId),eq(userSettings.openClaimAt,now)));
  return failed ? {reminderWarning:true} : {};
}

export async function daily(now: Date, publish: Publish = publishReminder, storage?: import("./storage.ts").StorageClient) {
  const stop = Date.now() + 50000;
  const { extendSeriesForUser, usersNeedingSeriesExtension } = await import("./series.ts");
  const { purgeAllExpiredAndOrphans } = await import("./files.ts");
  const [pushUsers, seriesUsers] = await Promise.all([
    db.selectDistinct({ id: pushSubscriptions.userId }).from(pushSubscriptions),
    usersNeedingSeriesExtension(now),
  ]);
  const pushSet = new Set(pushUsers.map((row) => row.id));
  const seriesSet = new Set(seriesUsers.map((row) => row.id));
  const allUsers = new Set([...pushSet, ...seriesSet]);
  let failed = false;
  for (const userId of allUsers) {
    if (Date.now() >= stop) return 500;
    if (seriesSet.has(userId)) {
      try {
        await extendSeriesForUser(userId, now);
      } catch {
        failed = true;
      }
    }
    if (!pushSet.has(userId)) continue;
    if (Date.now() >= stop) return 500;
    const result = await scheduleUser(userId, now, undefined, message => {
      if (Date.now() >= stop) throw Error("Sweep deadline");
      return publish(message);
    });
    if (result.reminderWarning) failed = true;
  }
  if (!(await purgeAllExpiredAndOrphans(now, { storage, stopAtMs: stop }))) failed = true;
  return failed ? 500 : 200;
}

type User = { id: string };
export type ReminderMutationResult<Extra extends Record<string, unknown> = Record<string, unknown>> =
  | boolean
  | Target
  | { target: boolean | Target; extra?: Extra };

export function runReminderAction<T, Extra extends Record<string, unknown> = Record<string, unknown>>(
  options: Omit<Parameters<typeof runTaskAction<User, T>>[0], "mutate"> & {
    mutate: (user: User, input: T) => Promise<ReminderMutationResult<Extra>>;
    now?: () => Date;
  },
): Promise<ActionResult & { [K in keyof Extra]?: Extra[K] }> {
  let warning = false;
  let extra: Partial<Extra> | undefined;
  return runTaskAction({
    ...options,
    mutate: async (user, input) => {
      const outcome = await options.mutate(user, input);
      const target = typeof outcome === "object" && "target" in outcome ? outcome.target : outcome;
      if (typeof outcome === "object" && "extra" in outcome && outcome.extra) extra = outcome.extra;
      if (typeof target === "boolean") return target;
      const now = options.now?.() ?? new Date();
      warning = !!(await scheduleUser(user.id, now, target)).reminderWarning;
      return true;
    },
  }).then((result) =>
    result.ok
      ? ({ ...result, ...(extra ?? {}), ...(warning ? { reminderWarning: true as const } : {}) } as ActionResult & { [K in keyof Extra]?: Extra[K] })
      : (result as ActionResult & { [K in keyof Extra]?: Extra[K] }),
  );
}

type Device = typeof pushSubscriptions.$inferSelect;
type Payload = NonNullable<Parameters<typeof push>[3]>;

export async function deliverReminder(
  message: Envelope,
  clock: () => Date = () => new Date(),
  transport: (device: Device, payload: Payload) => Promise<number> = (sub, data) =>
    push(sub, undefined, undefined, data),
) {
  const { userId, date } = message;
  const key = message.kind === "review" ? "review:" + date : reminderKey(message);
  const settings = await settingsFor(userId);
  if (!settings.enabled) return 200;
  const entry = (await entriesFor(userId, date, date, message))[0] ?? null;
  if (!isCurrent(message, entry, settings)) return 200;
  const devices = await db.select({ sub: pushSubscriptions }).from(pushSubscriptions)
    .leftJoin(sentReminders, and(eq(sentReminders.userId, userId), eq(sentReminders.key, key),
      eq(sentReminders.endpoint, pushSubscriptions.endpoint)))
    .where(and(eq(pushSubscriptions.userId, userId), isNull(sentReminders.key)));
  const text = deliveryText(message, entry, clock(), settings.locale);
  if (!text) return 200;
  const results = await Promise.allSettled(devices.map(async ({sub}) => {
    const { endpoint } = sub;
    const status = await transport(sub, { ...text, tag: messageId(message) });
    if (status === 404 || status === 410) {
      await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId),
        eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.auth, sub.auth), eq(pushSubscriptions.p256dh, sub.p256dh)));
      return true;
    }
    if (status < 200 || status >= 300) return false;
    await db.insert(sentReminders).values({userId,key,endpoint}).onConflictDoNothing();
    return true;
  }));
  return results.every(result => result.status === "fulfilled" && result.value) ? 200 : 500;
}
