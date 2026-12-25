import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { user, pushSubscriptions } from "../db/schema.ts";
import { eq } from "drizzle-orm";
const url = process.env.TEST_DATABASE_URL;
if (!url) throw Error("TEST_DATABASE_URL is required");
const parsed = new URL(url);
if (
  !["postgres:", "postgresql:"].includes(parsed.protocol) ||
  !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) ||
  parsed.search ||
  parsed.hash
)
  throw Error("TEST_DATABASE_URL must be local without query parameters");
process.env.DATABASE_URL = parsed.href;
const { db } = await import("../db/index.ts");
const { startRun, latest, deliver, receipt, revoke } = await import("./push.ts");
test("concurrent starts, partial publish, isolation, retry, duplicate, receipt and expiry", async (t) => {
  const userId = crypto.randomUUID();
  const endpoint = "https://web.push.apple.com/" + userId;
  await db.insert(user).values({ id: userId, name: "Test", email: userId + "@example.test" });
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });
  await db.insert(pushSubscriptions).values({ userId, endpoint, p256dh: "test", auth: "test" });
  const started = Date.now();
  const now = t.mock.method(Date, "now", () => started);
  const publishing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let count = 0;
  const publish = async () => {
    const call = ++count;
    if (call === 20) publishing.resolve();
    await release.promise;
    if (call === 2) throw Error();
  };
  const running = startRun(userId, endpoint, publish);
  await publishing.promise;
  const active = await latest(userId);
  try {
    assert.equal(await startRun(userId, endpoint, async () => {}), 0);
    assert.equal(await startRun(userId, endpoint, async () => {}, active[0].runId), 0);
    assert.deepEqual(await latest(userId), active);
  } finally {
    release.resolve();
    await running;
  }
  assert.equal(count, 20);
  const rows = await latest(userId);
  assert.equal(rows.length, 20);
  assert.equal(rows.filter((row) => row.error).length, 1);
  assert.deepEqual(await latest("other"), []);
  await assert.rejects(startRun("other", endpoint, publish));
  let status = 503,
    calls = 0;
  const server = createServer((_, res) => {
    calls++;
    res.writeHead(status).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const send = async () => (await fetch("http://127.0.0.1:" + addr.port, { method: "POST" })).status;
  const old = rows[0];
  now.mock.mockImplementation(() => started + 299999);
  assert.equal(await startRun(userId, endpoint, publish, old.runId), 0);
  now.mock.mockImplementation(() => started + 300000);
  assert.equal(await startRun(userId, endpoint, publish, old.runId), 20);
  assert.equal(await startRun(userId, endpoint, publish, old.runId), 0);
  const [first, second, third] = await latest(userId);
  assert.notEqual(first.runId, old.runId);
  now.mock.mockImplementation(() => started + 600001);
  assert.equal(await startRun(userId, endpoint, publish, first.runId), 0);
  assert.equal((await latest(userId))[0].runId, first.runId);
  await deliver(old.id, send);
  assert.equal(calls, 0);
  await revoke("other", endpoint);
  assert.equal(await deliver(first.id, send), 500);
  assert.equal((await latest(userId))[0].pushedAt, null);
  status = 201;
  assert.equal(await deliver(first.id, send), 200);
  assert.equal(await deliver(first.id, send), 200);
  assert.equal(calls, 2);
  assert.equal(await receipt(first.id, second.token), false);
  assert.equal(await receipt(first.id, first.token), true);
  assert.equal(await receipt(first.id, first.token), false);
  await revoke(userId, endpoint);
  await deliver(third.id, send);
  assert.equal(calls, 2);
  await db.insert(pushSubscriptions).values({ userId, endpoint, p256dh: "test", auth: "test" });
  status = 410;
  await deliver(second.id, send);
  assert.equal(
    (await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).length,
    0,
  );
});
