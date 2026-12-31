import { messagesFor } from "./i18n/messages.ts";
import { vi } from "./i18n/vi.ts";
import { resolveLocale, type Locale } from "./i18n/locale.ts";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { sendNotification } from "web-push";
import { db } from "../db/index.ts";
import { probes as p, pushSubscriptions as s, userSettings } from "../db/schema.ts";

export function allowed(endpoint: string) {
  if (!URL.canParse(endpoint)) return false;
  const u = new URL(endpoint);
  return (
    u.protocol === "https:" &&
    !u.port &&
    !u.username &&
    !u.password &&
    !u.hash &&
    ((u.hostname.length <= 253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+push\.apple\.com$/.test(u.hostname)) ||
      ["fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(u.hostname) ||
      /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname))
  );
}

export function plan(now: number) {
  const times = [new Date(now + 120000), new Date(now + 300000)];
  const minutes = [];
  for (let m = Math.floor(now / 60000) + 6; m <= now / 60000 + 2880; m++) {
    const local = (m + 420) % 1440;
    if (local >= 420 && local <= 1350) minutes.push(m);
  }
  const width = minutes.length / 18;
  for (let i = 0; i < 18; i++)
    times.push(new Date(minutes[Math.floor((i + 0.2 + Math.random() * 0.6) * width)] * 60000));
  return times;
}

const device = (userId: string, endpoint: string) => and(eq(s.userId, userId), eq(s.endpoint, endpoint));
export async function revoke(userId: string, endpoint: string) {
  await db.delete(s).where(device(userId, endpoint));
}

export async function subscription(userId: string, endpoint: string) {
  const [sub] = await db.select().from(s).where(device(userId, endpoint));
  if (!sub) throw Error("Missing subscription");
  return sub;
}

export async function latest(userId: string) {
  const run = db
    .select({ run: p.runId })
    .from(p)
    .where(eq(p.userId, userId))
    .orderBy(desc(p.scheduledAt))
    .limit(1);
  return db
    .select()
    .from(p)
    .where(and(eq(p.userId, userId), eq(p.runId, run)))
    .orderBy(p.scheduledAt);
}

export function retryStatus(rows: (typeof p.$inferSelect)[]) {
  if (!rows.some((row) => row.error === vi.push.scheduleUnconfirmed && !row.displayedAt)) return {};
  // The first probe is scheduled two minutes into the five-minute publishing window.
  const first = rows[0];
  const retryAt = +first.scheduledAt + (5 - 2) * 60000;
  return Date.now() >= retryAt ? { runId: first.runId } : { retryAt };
}

export async function startRun(
  userId: string,
  endpoint: string,
  publish: (id: string, date: Date) => Promise<unknown>,
  retryRun?: string,
) {
  await subscription(userId, endpoint);
  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const previous = await tx.select().from(p).where(eq(p.userId, userId)).orderBy(p.scheduledAt);
    const last = previous.at(-1);
    if (
      last &&
      +last.scheduledAt + 120000 > Date.now() &&
      (!retryRun || retryRun !== retryStatus(previous).runId)
    )
      return [];
    await tx.delete(p).where(eq(p.userId, userId));
    const runId = crypto.randomUUID();
    return tx
      .insert(p)
      .values(
        plan(Date.now()).map((scheduledAt) => ({
          userId,
          runId,
          scheduledAt,
          endpoint,
          error: vi.push.scheduleUnconfirmed,
        })),
      )
      .returning();
  });
  await Promise.all(
    rows.map(async (row) => {
      try {
        await publish(row.id, row.scheduledAt);
      } catch {
        return;
      }
      await db
        .update(p)
        .set({ error: null })
        .where(and(eq(p.id, row.id), eq(p.userId, userId), isNull(p.receivedAt)));
    }),
  );
  return rows.length;
}

type Sub = typeof s.$inferSelect;
export async function push(sub: Sub, id?: string, token?: string, reminder?: {
  title: string; body: string; url: string; tag: string; ttl: number;
}) {
  const origin = new URL(process.env.BETTER_AUTH_URL!);
  if (origin.protocol !== "https:" || !allowed(sub.endpoint)) throw Error("Invalid origin");
  const [settings] = reminder ? [] : await db.select({ locale: userSettings.locale }).from(userSettings).where(eq(userSettings.userId, sub.userId));
  const m = messagesFor(resolveLocale(settings?.locale)).push;
  const notification = reminder ? {
    title: reminder.title, body: reminder.body, tag: reminder.tag, navigate: origin.origin + reminder.url,
  } : {
    title: "Orbit",
    body: id ? m.scheduledReminder : m.testNotification,
    navigate: origin.origin + "/preferences#reminders",
    tag: id ?? "test",
    data: { id, token },
  };
  try {
    const result = await sendNotification(
      { endpoint: sub.endpoint, keys: { auth: sub.auth, p256dh: sub.p256dh } },
      JSON.stringify({ web_push: 8030, mutable: true, notification }),
      {
        vapidDetails: {
          subject: origin.origin,
          publicKey: process.env.VAPID_PUBLIC_KEY!,
          privateKey: process.env.VAPID_PRIVATE_KEY!,
        },
        timeout: 10000,
        ...(reminder ? { TTL: reminder.ttl } : {}),
        urgency: "high",
      },
    );
    return result.statusCode;
  } catch (e) {
    return (e as { statusCode?: number }).statusCode ?? 500;
  }
}

export async function send(sub: Sub, id?: string, token?: string, transport = push) {
  const status = await transport(sub, id, token);
  if (status === 404 || status === 410) {
    await db.delete(s).where(and(device(sub.userId, sub.endpoint), eq(s.auth, sub.auth)));
    return "expired";
  }
  return status >= 200 && status < 300 ? "ok" : "retry";
}

export async function deliver(id: string, transport = push) {
  const [row] = await db
    .update(p)
    .set({ receivedAt: sql`coalesce(${p.receivedAt},now())` })
    .where(and(eq(p.id, id), isNull(p.pushedAt)))
    .returning();
  if (!row) return 200;
  const [sub] = await db.select().from(s).where(device(row.userId, row.endpoint));
  const result = sub ? await send(sub, id, row.token, transport) : "expired";
  await db
    .update(p)
    .set(
      result === "ok"
        ? { pushedAt: new Date(), error: null }
        : { error: result === "expired" ? vi.push.subscriptionExpired : vi.push.sendFailed },
    )
    .where(and(eq(p.id, id), isNull(p.pushedAt)));
  return result === "retry" ? 500 : 200;
}

export async function receipt(id: string, token: string) {
  const result = await db
    .update(p)
    .set({ displayedAt: new Date() })
    .where(and(eq(p.id, id), eq(p.token, token), isNull(p.displayedAt)));
  return result.rowCount === 1;
}

export function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
}

export function verdict(rows: Pick<typeof p.$inferSelect, "scheduledAt" | "displayedAt" | "error">[], locale: Locale = "vi") {
  const m = messagesFor(locale).push;
  if (
    rows.some((r) =>
      r.displayedAt ? +r.displayedAt - +r.scheduledAt > 120000 : r.error === vi.push.subscriptionExpired,
    )
  )
    return m.failed;
  if (rows.length === 20 && rows.every((r) => r.displayedAt)) return m.passed;
  const last = rows.at(-1);
  return last && Date.now() > +last.scheduledAt + 120000 ? m.unknown : m.testing;
}

// Persisted probe statuses remain readable by the previous release.
export function probeErrorText(error: string, locale: Locale): string {
  const m = messagesFor(locale).push;
  if (error === vi.push.scheduleUnconfirmed) return m.scheduleUnconfirmed;
  if (error === vi.push.subscriptionExpired) return m.subscriptionExpired;
  if (error === vi.push.sendFailed) return m.sendFailed;
  return error;
}
