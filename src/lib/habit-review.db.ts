import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq } from "drizzle-orm";
import { habits, user } from "../db/schema.ts";
import { reviewRevision } from "./habit-review-state.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { createHabitActions, getHabits } = await import("./habits.ts");
const { getHabitEntries } = await import("./habit-entries.ts");
const { getHabitReview } = await import("./habit-review.ts");
after(() => db.$client.end());

test.before(() => test.mock.timers.enable({ apis: ["Date"], now: Date.parse("2025-01-07T05:00:00Z") }));
const date = "2025-01-06";
function form(values: Record<string, string>, zeroIds: string[] = []) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  for (const id of zeroIds) data.append("zeroId", id);
  return data;
}

async function setup(t: TestContext) {
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name: id, email: id + "@example.test" });
  t.after(async () => {
    await db.delete(habits).where(eq(habits.userId, id));
    await db.delete(user).where(eq(user.id, id));
  });
  const { saveHabitReview, saveHabitEntry } = createHabitActions({ getUser: async () => ({ id }), revalidate() {} });
  const entries = () => getHabitEntries(id, date, date);
  return {
    id, entries,
    async habit(fields: Partial<typeof habits.$inferInsert> = {}) {
      const [row] = await db.insert(habits).values({
        userId: id, name: crypto.randomUUID(), direction: "build", measure: "check", period: "day", target: "1", startDate: date, ...fields,
      }).returning();
      return row.id;
    },
    entry: (habitId: string, action: string, extra: Record<string, string> = {}) =>
      saveHabitEntry(form({ habitId, action, date, amount: "1", ...extra })),
    revision: async () => reviewRevision((await getHabits(id)).habits, await entries(), date),
    close: (revision: string, ids: string[], extra: Record<string, string> = {}) =>
      saveHabitReview(form({ action: "close", date, revision, note: "Reviewed", ...extra }, ids)),
    reopen: (closedAt: string) => saveHabitReview(form({ action: "reopen", date, closedAt })),
    review: () => getHabitReview(id, date),
  };
}

test("reviews require explicit zeros only for due blanks and keep skips distinct", async t => {
  const a = await setup(t);
  const limit = await a.habit({ direction: "limit", target: "0" });
  const weekly = await a.habit({ period: "week", target: "3" });
  const skipped = await a.habit();
  const off = await a.habit({ frequency: "weekdays", days: [2] });
  await a.habit({ pausedAt: new Date() });
  await a.habit({ archivedAt: new Date() });
  assert.ok((await a.entry(skipped, "skip")).ok);
  const revision = await a.revision();
  for (const ids of [[weekly], [limit], [weekly, limit, skipped], [weekly, limit, off]]) {
    assert.equal((await a.close(revision, ids)).ok, false);
  }
  assert.equal(await a.review(), null);
  assert.ok((await a.close(revision, [weekly, limit])).ok);
  const review = await a.review();
  assert.ok(review);
  assert.deepEqual(review.zeroIds.toSorted(), [weekly, limit].sort());
  assert.equal(review.note, "Reviewed");
  assert.deepEqual((await a.entries()).map(e => [e.habitId, e.amount]), [[skipped, "0.000"]]);
});

test("closed dates isolate users and block changes until reopened with the matching timestamp", async t => {
  const a = await setup(t), b = await setup(t);
  const habit = await a.habit({ measure: "quantity" });
  const other = await b.habit();
  assert.equal((await a.close(await a.revision(), [other])).ok, false);
  assert.ok((await a.entry(habit, "add")).ok);
  const [entry] = await a.entries();
  assert.ok((await a.close(await a.revision(), [])).ok);
  const review = await a.review();
  assert.ok(review);
  const stamp = review.closedAt.toISOString();
  assert.equal(await b.review(), null);
  assert.equal(await getHabitReview(a.id, "2025-01-07"), null);
  assert.equal((await b.reopen(stamp)).ok, false);
  assert.ok((await b.entry(other, "add")).ok);
  assert.ok((await a.entry(habit, "add", { date: "2025-01-07" })).ok);
  assert.equal((await a.reopen(new Date(0).toISOString())).ok, false);
  for (const action of ["add", "edit", "delete"]) {
    assert.equal((await a.entry(habit, action, { id: entry.id, amount: "2" })).ok, false);
  }
  assert.deepEqual(await a.entries(), [entry]);
  assert.ok((await a.reopen(stamp)).ok);
  assert.equal(await a.review(), null);
  assert.ok((await a.entry(habit, "delete", { id: entry.id })).ok);
});

test("empty days, invalid submissions, future dates and stale amounts cannot close", async t => {
  const a = await setup(t);
  assert.equal((await a.close(await a.revision(), [])).ok, false);
  const habit = await a.habit({ measure: "quantity" });
  const revision = await a.revision();
  assert.equal((await a.close(revision, [habit], { date: "9999-01-01" })).ok, false);
  assert.equal((await a.close(revision, [habit], { note: "a".repeat(10001) })).ok, false);
  assert.equal((await a.close("", [habit])).ok, false);
  assert.ok((await a.entry(habit, "add")).ok);
  const before = await a.revision();
  const [entry] = await a.entries();
  assert.ok((await a.entry(habit, "edit", { id: entry.id, amount: "2" })).ok);
  assert.equal((await a.close(before, [])).ok, false);
  assert.equal(await a.review(), null);
});

test("a concurrent entry and an explicit zero never both succeed", async t => {
  const a = await setup(t);
  const habit = await a.habit();
  const revision = await a.revision();
  const [close, add] = await Promise.all([a.close(revision, [habit]), a.entry(habit, "add")]);
  assert.notEqual(close.ok, add.ok);
  assert.equal(!!(await a.review()), close.ok);
  assert.equal((await a.entries()).length, add.ok ? 1 : 0);
});
