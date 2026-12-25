import { after } from "next/server.js";
import { createHash } from "node:crypto";
import { reminderKey, type ReminderMessage } from "./reminder-plan.ts";

import { Client, Receiver } from "@upstash/qstash";

const callback = () => new URL("/api/probe", process.env.BETTER_AUTH_URL).href;

export async function verified(
  body: string,
  signature: string,
  currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY,
  nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY,
  path = "/api/probe",
) {
  if (!signature || !currentSigningKey || !nextSigningKey) return false;
  try {
    return await new Receiver({ currentSigningKey, nextSigningKey, devMode: false }).verify({
      body,
      signature,
      url: new URL(path, process.env.BETTER_AUTH_URL).href,
    });
  } catch {
    return false;
  }
}

export function publish(id: string, date: Date) {
  return new Client({ token: process.env.QSTASH_TOKEN }).publishJSON({
    url: callback(),
    body: { id },
    deduplicationId: id,
    notBefore: Math.ceil(+date / 1000),
  });
}

export type Envelope = ReminderMessage & { userId: string };

export function messageId(message: Envelope) {
  return createHash("sha256")
    .update(JSON.stringify([message.userId, reminderKey(message)]))
    .digest("hex");
}

export async function publishReminder(message: Envelope, timeout = 800) {
  const destination = new URL("/api/reminders", process.env.BETTER_AUTH_URL);
  const base = process.env.QSTASH_URL || "https://qstash.upstash.io";
  const response = await fetch(`${base}/v2/publish/${destination.href}`, {
    method: "POST",
    signal: AbortSignal.timeout(timeout),
    headers: {
      Authorization: "Bearer " + process.env.QSTASH_TOKEN,
      "Content-Type": "application/json",
      "Upstash-Deduplication-Id": messageId(message),
      "Upstash-Not-Before": String(Math.ceil(Date.parse(message.at) / 1000)),
    },
    body: JSON.stringify(message),
  });
  if (!response.ok) throw Error("Reminder publish failed");
}

export async function publishForSave(message: Envelope, defer: (work: () => Promise<void>) => void = after) {
  try {
    await publishReminder(message);
  } catch {
    defer(async () => {
      for (const delay of [5000, 10000]) {
        await new Promise(resolve => setTimeout(resolve, delay));
        try {
          await publishReminder(message, 3000);
          return;
        } catch { /* The next bounded attempt reuses the deduplication id. */ }
      }
    });
    throw Error("Reminder publish failed");
  }
}

export async function ensureDaily() {
  const schedules = new Client({ retry: false, devMode: false }).schedules;
  const destination = new URL("/api/reminders/daily", process.env.BETTER_AUTH_URL).href;
  const scheduleId = "orbit-" + createHash("sha256").update(destination).digest("hex").slice(0, 20);
  const cron = "0 2,8,14,20 * * *"; // 03:00, 09:00, 15:00 and 21:00 in Vietnam
  const current = (await schedules.list()).find((row) => row.scheduleId === scheduleId);
  if (current && current.destination === destination && current.cron === cron && !current.isPaused) return false;
  await schedules.create({ scheduleId, destination, cron, body: "{}" });
  if (current?.isPaused) await schedules.resume({ schedule: scheduleId });
  return true;
}
