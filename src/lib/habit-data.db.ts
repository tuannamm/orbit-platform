import assert from "node:assert/strict";
import { after, test } from "node:test";
import { inArray } from "drizzle-orm";
import { user, habits, habitReviews } from "../db/schema.ts";
import { vi } from "./i18n/vi.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { seedHabits } = await import("./habit-demo.ts");
const { getHabitStats } = await import("./habit-stats.ts");
const { createHabitActions, getHabits } = await import("./habits.ts");
after(() => db.$client.end());

test("sample cleanup preserves personal entries, mixed reviews, groups in use and other accounts", async t => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const [id, other] = ids;
  await db.insert(user).values(ids.map(id => ({ id, name: id, email: id + "@example.test" })));
  t.after(async () => {
    await db.delete(habits).where(inArray(habits.userId, ids));
    await db.delete(user).where(inArray(user.id, ids));
  });
  const today = "2025-05-30";
  await seedHabits(id, today, vi.habitStats);
  await assert.rejects(seedHabits(id, today, vi.habitStats));
  const { groups, habits: rows } = await getHabits(id);
  const stats = await getHabitStats(id, today);
  assert.equal(stats.samples.length, 6);
  assert.equal(stats.reviews.length, 180);
  assert.ok(stats.entries.length > 900);
  assert.equal((await getHabitStats(other, today)).entries.length, 0);
  const base = { name: "Personal", startDate: today, target: "1", direction: "build", period: "day", measure: "check" } as const;
  const [personal] = await db.insert(habits).values([{ ...base, userId: id, groupId: groups[0].id }, { ...base, userId: other }]).returning();
  await db.insert(habitReviews).values({ userId: id, date: today, habitIds: [personal.id, rows[0].id], zeroIds: [personal.id], note: "Personal" });
  const actions = createHabitActions({ getUser: async () => ({ id }), revalidate() {} });
  assert.ok((await actions.clearHabits("sample")).ok);
  const left = await getHabits(id);
  assert.equal(left.groups.length, 1);
  assert.deepEqual(left.habits.map(h => h.id), [personal.id]);
  assert.deepEqual((await getHabitStats(id, today)).reviews, [{ date: today, habitIds: [personal.id], zeroIds: [personal.id] }]);
  assert.ok((await actions.clearHabits("all")).ok);
  assert.equal((await getHabits(id)).habits.length, 0);
  assert.equal((await getHabits(other)).habits.length, 1);
});
