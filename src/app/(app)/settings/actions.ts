"use server";

import { eq } from "drizzle-orm";
import { db, redactFailure } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { allowed, revoke, send, startRun, subscription } from "@/lib/push";
import { publish } from "@/lib/qstash";

export async function registerPush(data: PushSubscriptionJSON) {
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
    throw Error("Invalid subscription");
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
  if (!rows.length) throw Error("Device already registered");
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
