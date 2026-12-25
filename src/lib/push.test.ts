import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { DrizzleQueryError } from "drizzle-orm";
import { redactFailure } from "../db/index.ts";
import { verdict, allowed, plan } from "./push.ts";
import { verified } from "./qstash.ts";
test("20 distinct times within 48 hours across Vietnam midnight", () => {
  for (let hour = 0; hour < 24; hour++) {
    const now = Date.UTC(2026, 11, 31, hour, 59, 30);
    const times = plan(now).map(Number);
    assert.equal(times.length, 20);
    assert.deepEqual(times.slice(0, 2), [now + 120000, now + 300000]);
    times.slice(2).forEach((time, i) => {
      const minute = (time / 60000 + 420) % 1440;
      assert.ok(minute >= 420 && minute <= 1350 && time > times[i + 1] && time <= now + 48 * 3600000);
    });
  }
});

test("only HTTPS push providers on port 443", () => {
  for (const host of [
    "a.b-2.push.apple.com",
    "web.push.apple.com",
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "wns2-bl2p.notify.windows.com",
  ])
    assert.ok(allowed("https://" + host + "/x"));
  for (const url of [
    "bad",
    "https://push.apple.com",
    "https://fakepush.apple.com",
    "https://x..push.apple.com",
    "https://-a.push.apple.com",
    "http://web.push.apple.com",
    "https://web.push.apple.com.evil.org",
    "https://fcm.googleapis.com@localhost",
    "https://localhost",
    "https://fcm.googleapis.com:8443",
    "https://evilnotify.windows.com",
  ])
    assert.equal(allowed(url), false);
});

test("missing keys and malformed signatures fail closed", async () => {
  assert.equal(await verified("{}", "bad", "a", ""), false);
  assert.equal(await verified("{}", "bad", "a", "b"), false);
});

test("only 20 measured displays within two minutes pass", () => {
  const row = { scheduledAt: new Date(0), displayedAt: new Date(120000), error: null };
  const future = { scheduledAt: new Date(Date.now() + 60000), displayedAt: null };
  for (const error of ["Chưa xác nhận lịch", "Gửi lỗi"]) {
    assert.equal(verdict([{ ...future, error }]), "Đang thử");
    assert.equal(verdict([{ ...row, displayedAt: null, error }]), "Chưa rõ");
    assert.equal(verdict(Array(20).fill({ ...row, error })), "Số liệu đạt");
  }
  assert.equal(verdict([{ ...future, error: "Đăng ký hết hạn" }]), "Không đạt");
  const rows = Array(19).fill(row);
  assert.equal(verdict([...rows, row]), "Số liệu đạt");
  assert.equal(verdict([...rows, { ...row, displayedAt: null }]), "Chưa rõ");
  assert.equal(verdict([...rows, { ...row, displayedAt: new Date(120001) }]), "Không đạt");
});

test("uncaught query failures retain the code without exposing parameters or causes", () => {
  const cause = Object.assign(new Error("secret-token"), { code: "ECONNREFUSED" });
  const failure = new DrizzleQueryError("insert into push_subscriptions", ["secret-endpoint"], cause);
  assert.throws(() => redactFailure(failure), (error) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /ECONNREFUSED/);
    assert.doesNotMatch(inspect(error), /secret-token|secret-endpoint|push_subscriptions/);
    return true;
  });
});
