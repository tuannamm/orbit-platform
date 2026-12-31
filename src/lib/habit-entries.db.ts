import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq } from "drizzle-orm";
import { habits, user } from "../db/schema.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { createHabitActions } = await import("./habits.ts");
const { getHabitEntries } = await import("./habit-entries.ts");
after(() => db.$client.end());

test.before(() => test.mock.timers.enable({ apis: ["Date"], now: Date.parse("2025-01-07T05:00:00Z") }));
const date = "2025-01-06";
async function setup(t: TestContext, fields: Partial<typeof habits.$inferInsert> = {}) {
  const id = crypto.randomUUID();
  await db.insert(user).values({ id, name: id, email: id + "@example.test" });
  t.after(async () => {
    await db.delete(habits).where(eq(habits.userId, id));
    await db.delete(user).where(eq(user.id, id));
  });
  const [habit] = await db.insert(habits).values({
    userId: id, name: "Read", direction: "build", measure: "check", period: "day", target: "1", startDate: date, ...fields,
  }).returning();
  const actions = createHabitActions({ getUser: async () => ({ id }), revalidate() {} });
  return {
    id, habitId: habit.id, rows: () => getHabitEntries(id, date, date),
    save(action: string, extra: Record<string, string> = {}) {
      const form = new FormData();
      for (const [key, value] of Object.entries({ action, habitId: habit.id, date, amount: "1", ...extra })) form.set(key, value);
      return actions.saveHabitEntry(form);
    },
  };
}

test("entries isolate owners, dates and updates", async t => {
  const a = await setup(t, { measure: "quantity", startDate: "2025-01-05" });
  assert.equal((await a.save("add", { date: "2025-01-05" })).ok, false);
  const b = await setup(t);
  assert.ok((await a.save("add", { amount: "1,25" })).ok);
  assert.ok((await a.save("add", { date: "2025-01-07" })).ok);
  const [entry] = await a.rows();
  assert.deepEqual((await a.rows()).map(row => row.amount), ["1.250"]);
  assert.deepEqual(await b.rows(), []);
  assert.equal((await b.save("add", { habitId: a.habitId })).ok, false);
  assert.equal((await b.save("delete", { id: entry.id })).ok, false);
  assert.equal((await a.save("edit", { id: entry.id, date: "2025-01-07" })).ok, false);
  assert.ok((await a.save("edit", { id: entry.id, amount: "2" })).ok);
  assert.deepEqual((await a.rows())[0], { ...entry, amount: "2.000" });
  assert.ok((await a.save("delete", { id: entry.id })).ok);
  assert.deepEqual(await a.rows(), []);
  assert.equal((await getHabitEntries(a.id, date, "2025-01-07")).length, 1);
});

test("skips are exclusive and reversible, including concurrent submissions", async t => {
  const a = await setup(t, { direction: "limit", target: "0" });
  const results = await Promise.all([a.save("skip"), a.save("skip")]);
  assert.equal(results.filter(r => r.ok).length, 1);
  const [skip] = await a.rows();
  assert.equal(skip.amount, "0.000");
  assert.equal((await a.save("edit", { id: skip.id })).ok, false);
  assert.equal((await a.save("add")).ok, false);
  assert.ok((await a.save("delete", { id: skip.id })).ok);
  assert.ok((await a.save("add")).ok);
  assert.ok((await a.save("add")).ok);
  assert.equal((await a.save("skip")).ok, false);
  assert.equal((await a.rows()).length, 2);
});

test("a yes/no limit accepts only one occurrence per day", async t => {
  const a = await setup(t, { direction: "limit", target: "0", binaryLimit: true });
  const results = await Promise.all([a.save("add"), a.save("add")]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.ok((await a.save("add", { date: "2025-01-07" })).ok);
});

test("daily binary checks reject duplicates, invalid inputs and off-schedule dates", async t => {
  const a = await setup(t, { frequency: "weekdays", days: [1] });
  for (const date of ["2025-01-05", "2025-01-07", "9999-12-31", "bad"]) {
    assert.equal((await a.save("add", { date })).ok, false);
  }
  for (const amount of ["0", "1.1", "2", "-1", "1e0", "1.0000", "NaN"]) {
    assert.equal((await a.save("add", { amount })).ok, false);
  }
  const results = await Promise.all([a.save("add"), a.save("add")]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal((await a.rows()).length, 1);
});

test("cumulative checks can repeat and inactive habits reject writes", async t => {
  const a = await setup(t, { period: "week", target: "5" });
  assert.ok((await a.save("add")).ok);
  assert.ok((await a.save("add")).ok);
  for (const fields of [{ pausedAt: new Date() }, { archivedAt: new Date(), pausedAt: null }]) {
    await db.update(habits).set(fields).where(eq(habits.id, a.habitId));
    assert.equal((await a.save("add")).ok, false);
  }
});

test("notes and local time survive edits and monthly reads filter by habit", async t => {
  const a = await setup(t);
  assert.equal((await a.save("add", { time: "25:00" })).ok, false);
  assert.equal((await a.save("add", { note: "a".repeat(10001) })).ok, false);
  assert.ok((await a.save("add", { time: "06:15", note: "  walk  " })).ok);
  const [entry] = await a.rows();
  assert.equal(entry.recordedAt.toISOString(), "2025-01-05T23:15:00.000Z");
  assert.equal(entry.note, "walk");
  assert.deepEqual(await getHabitEntries(a.id, date, date, crypto.randomUUID()), []);
  assert.ok((await a.save("edit", { id: entry.id, note: "" })).ok);
  assert.deepEqual(await a.rows(), [{ ...entry, note: null }]);
});
