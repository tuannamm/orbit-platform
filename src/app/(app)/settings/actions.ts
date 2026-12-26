"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { LOCALE_COOKIE, isLocale } from "@/lib/i18n/locale";
import { getUser } from "@/lib/session";
import { eq } from "drizzle-orm";
import { db, redactFailure } from "@/db";
import { pushSubscriptions, userSettings } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { allowed, revoke, send, startRun, subscription } from "@/lib/push";
import { ensureDaily, publish } from "@/lib/qstash";

import { settingsFor, scheduleUser, planOnOpen } from "@/lib/reminders";
import { parseRequiredTime } from "@/lib/tasks";
import { createClearDataActions } from "@/lib/clear-data";

const clearDataActions = createClearDataActions({ getUser, revalidate: () => revalidatePath("/", "layout") });

export async function clearDataCounts() {
  return clearDataActions.counts();
}

export async function clearAllData() {
  return clearDataActions.clear();
}

export async function registerPush(data: PushSubscriptionJSON): Promise<{ reminderWarning?: true }> {
  const { id: userId } = await requireUser();
  const { endpoint, keys } = data;
  const p256dh = keys?.p256dh,
    auth = keys?.auth;
  if (
    typeof endpoint !== "string" ||
    endpoint.length > 4096 ||
    !allowed(endpoint) ||
    typeof p256dh !== "string" ||
    !/^[\w-]{87}$/.test(p256dh) ||
    typeof auth !== "string" ||
    !/^[\w-]{22}$/.test(auth)
  )
    throw Error("subscriptionInvalid");
  const [known] = await db.select({ userId: pushSubscriptions.userId }).from(pushSubscriptions)
    .where(eq(pushSubscriptions.endpoint, endpoint)).catch(redactFailure);
  const rows = await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint, p256dh, auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { p256dh, auth },
      setWhere: eq(pushSubscriptions.userId, userId),
    })
    .returning()
    .catch(redactFailure);
  if (!rows.length) throw Error("deviceRegistered");
  return known ? {} : scheduleUser(userId, new Date());
}

export async function testPush(endpoint: string) {
  const { id } = await requireUser();
  const sub = await subscription(id, endpoint).catch(redactFailure);
  return (await send(sub).catch(redactFailure)) === "ok";
}

export async function begin(endpoint: string, retryRun?: string) {
  const { id } = await requireUser();
  return startRun(id, endpoint, publish, retryRun).catch(redactFailure);
}

export async function removePush(endpoint: string) {
  const { id } = await requireUser();
  await revoke(id, endpoint).catch(redactFailure);
}

export async function reminderSettings() {
  const { id } = await requireUser();
  return settingsFor(id).catch(redactFailure);
}

export async function checkDailySchedule() {
  const { id } = await requireUser();
  try {
    const plan = await planOnOpen(id, new Date(), undefined, ensureDaily);
    return !plan.reminderWarning;
  } catch {
    return false;
  }
}

export async function saveReminderSettings(enabled: boolean, time: string) {
  const { id: userId } = await requireUser();
  if (typeof enabled !== "boolean") throw Error("switchInvalid");
  const reviewTime = parseRequiredTime(time);
  const old = await settingsFor(userId).catch(redactFailure);
  await db.insert(userSettings).values({ userId, enabled, reviewTime })
    .onConflictDoUpdate({ target: userSettings.userId, set: { enabled, reviewTime } }).catch(redactFailure);
  if (!enabled || (old.enabled && old.reviewTime === reviewTime)) return {};
  return scheduleUser(userId, new Date(), old.enabled ? { kind: "review" } : undefined);
}

export async function setLocale(value: unknown): Promise<import("@/lib/tasks").ActionResult> {
  if (!isLocale(value)) return { ok: false, code: "invalid", error: "localeInvalid" };
  try {
    const user = await getUser();
    if (user) {
      await db.insert(userSettings).values({ userId: user.id, locale: value })
        .onConflictDoUpdate({ target: userSettings.userId, set: { locale: value } });
    }
    (await cookies()).set(LOCALE_COOKIE, value, {
      path: "/", maxAge: 31536000, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch {
    return { ok: false, code: "error", error: "save" };
  }
}
