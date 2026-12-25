import assert from "node:assert/strict";
import { test } from "node:test";
import { publishForSave, ensureDaily } from "./qstash.ts";

const message = { userId: "u", kind: "review" as const, date: "2028-01-01", at: "2028-01-01T15:30:00.000Z" };

for (const error of ["timeout", "refusal"]) {
  test("retry once after response for " + error, async (t) => {
    process.env.BETTER_AUTH_URL = "http://127.0.0.1:8575";
    const calls: RequestInit[] = [];
    const timeouts: number[] = [];
    t.mock.method(AbortSignal, "timeout", (ms: number) => {
      timeouts.push(ms);
      return new AbortController().signal;
    });
    t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
      calls.push(options);
      if (calls.length > 1) return new Response();
      if (error === "timeout") throw new DOMException("timeout", "TimeoutError");
      return new Response(null, { status: 503 });
    });
    const queued: (() => Promise<void>)[] = [];
    await assert.rejects(
      publishForSave(message, (work) => {
        queued.push(work);
      }),
    );
    assert.equal(calls.length, 1);
    assert.equal(queued.length, 1);
    await queued[0]();
    assert.deepEqual(timeouts, [800, 10000]);
    assert.deepEqual(calls[0].headers, calls[1].headers);
    assert.equal(calls[0].body, calls[1].body);
  });
}

test("replace daily cron in place and reuse it", async (t) => {
  process.env.BETTER_AUTH_URL = "http://127.0.0.1:8575";
  process.env.QSTASH_TOKEN = "local";
  const schedules = new Map<string, string>();
  let writes = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    const headers = new Headers(options.headers);
    const id = headers.get("Upstash-Schedule-Id");
    if (id) {
      writes++;
      schedules.set(id, headers.get("Upstash-Cron")!);
      return Response.json({ scheduleId: id });
    }
    return Response.json(
      Array.from(schedules, ([scheduleId, cron]) => ({
        scheduleId,
        cron,
        destination: process.env.BETTER_AUTH_URL + "/api/reminders/daily",
        isPaused: false,
      })),
    );
  });
  await ensureDaily();
  const [id] = schedules.keys();
  schedules.set(id, "0 20 * * *");
  assert.equal(await ensureDaily(), true);
  assert.equal(await ensureDaily(), false);
  assert.equal(writes, 2);
  assert.deepEqual([...schedules], [[id, "0 2,8,14,20 * * *"]]);
});

test("route deadline returns a retryable response for stalled work", async () => {
  const { withDeadline } = await import("./reminder-callback.ts");
  const stalled = new Promise<Response>(() => {});
  assert.equal((await withDeadline(stalled, 10)).status, 500);
  assert.equal((await withDeadline(Promise.resolve(new Response()), 10)).status, 200);
});
