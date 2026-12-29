import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { habitGroups, habits, user } from "../db/schema.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { getHabits } = await import("./habits.ts");
const { createCategoryActions, createDefaultCategories, getCategories } = await import("./categories.ts");
after(() => db.$client.end());

async function setup(t: TestContext) {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a, b].map(id => ({ id, name: id, email: id + "@example.test" })));
  t.after(async () => {
    await db.delete(habits).where(inArray(habits.userId, [a, b]));
    await db.delete(user).where(inArray(user.id, [a, b]));
  });
  await createDefaultCategories(a);
  await createDefaultCategories(b);
  return { a, b, ...createCategoryActions({ getUser: async () => ({ id: a }), revalidate() {} }) };
}

function habit(userId: string): typeof habits.$inferInsert {
  return { userId, name: "Read", direction: "build", measure: "quantity", period: "day", target: "1", startDate: "2027-01-01" };
}

function databaseError(code: string) {
  return (error: unknown) => {
    const value = error as { code?: string; cause?: { code?: string } };
    return (value.code ?? value.cause?.code) === code;
  };
}

test("habit reads isolate owners and include archived habits and categories", async t => {
  const { a, b } = await setup(t);
  const [ownCategory] = await getCategories(a);
  const [foreignCategory] = await getCategories(b);
  const [ownGroup, foreignGroup] = await db.insert(habitGroups).values([
    { userId: a, name: "Morning" }, { userId: b, name: "Private" },
  ]).returning();
  const [active, archived, foreign] = await db.insert(habits).values([
    { ...habit(a), groupId: ownGroup.id, categoryId: ownCategory.id },
    { ...habit(a), archivedAt: new Date("2027-01-02T00:00:00Z") },
    { ...habit(b), groupId: foreignGroup.id, categoryId: foreignCategory.id },
  ]).returning();
  const own = await getHabits(a);
  assert.deepEqual(own.groups.map(row => row.id), [ownGroup.id]);
  assert.deepEqual(own.habits.map(row => row.id).sort(), [active.id, archived.id].sort());
  assert.ok(own.habits.find(row => row.id === archived.id)?.archivedAt);
  assert.deepEqual(own.categories, await getCategories(a));
  const other = await getHabits(b);
  assert.deepEqual(other.groups.map(row => row.id), [foreignGroup.id]);
  assert.deepEqual(other.habits.map(row => row.id), [foreign.id]);
  assert.deepEqual(other.categories, await getCategories(b));
  assert.deepEqual(await getHabits(crypto.randomUUID()), { groups: [], habits: [], categories: [] });
});

test("category delete and undo preserve active and archived habits and their groups", async t => {
  const x = await setup(t);
  const [category] = await getCategories(x.a);
  const [foreignCategory] = await getCategories(x.b);
  const [group] = await db.insert(habitGroups).values({ userId: x.a, name: "Morning" }).returning();
  const original = await db.insert(habits).values([
    { ...habit(x.a), groupId: group.id, categoryId: category.id },
    { ...habit(x.a), groupId: group.id, categoryId: category.id, archivedAt: new Date("2027-01-02T00:00:00Z") },
  ]).returning();
  const [foreign] = await db.insert(habits).values({ ...habit(x.b), categoryId: foreignCategory.id }).returning();
  const deleted = await x.deleteCategory(category.id);
  assert.ok(deleted.ok);
  const detached = await getHabits(x.a);
  assert.equal(detached.habits.length, 2);
  for (const row of detached.habits) {
    assert.equal(row.categoryId, null);
    assert.equal(row.groupId, group.id);
  }
  const other = createCategoryActions({ getUser: async () => ({ id: x.b }), revalidate() {} });
  assert.equal((await other.restoreCategory(deleted.data.undo)).ok, false);
  assert.ok((await x.restoreCategory(deleted.data.undo)).ok);
  const restored = await db.select().from(habits).where(eq(habits.userId, x.a));
  assert.deepEqual(restored.sort((a, b) => a.id.localeCompare(b.id)), original.sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(await db.select().from(habits).where(eq(habits.userId, x.b)), [foreign]);
});

test("habit group foreign key requires the same owner", async t => {
  const { a, b } = await setup(t);
  const [group] = await db.insert(habitGroups).values({ userId: a, name: "Morning" }).returning();
  await db.insert(habits).values({ ...habit(a), groupId: group.id });
  await assert.rejects(db.insert(habits).values({ ...habit(b), groupId: group.id }), databaseError("23503"));
  assert.equal((await getHabits(b)).habits.length, 0);
});

test("zero limit targets are valid while zero build and negative targets are rejected", async t => {
  const { a } = await setup(t);
  await db.insert(habits).values({ ...habit(a), direction: "limit", target: "0" });
  for (const values of [
    { direction: "build" as const, target: "0" },
    { direction: "build" as const, target: "-1" },
    { direction: "limit" as const, target: "-1" },
    { direction: "limit" as const, target: "NaN" },
  ]) {
    await assert.rejects(db.insert(habits).values({ ...habit(a), ...values }), databaseError("23514"));
  }
  const rows = (await getHabits(a)).habits;
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].target), 0);
});
