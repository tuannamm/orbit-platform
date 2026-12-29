import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { habitEntries, habitGoalHistory, habitGroups, habits, user } from "../db/schema.ts";

const url = new URL(process.env.TEST_DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
process.env.DATABASE_URL = url.href;
const { db } = await import("../db/index.ts");
const { createHabitActions, getHabits } = await import("./habits.ts");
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

const actions = (id: string) => createHabitActions({ getUser: async () => ({ id }), revalidate() {} });
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const read = { name: "Read", direction: "build", measure: "duration", period: "week", target: "210", startDate: "2027-01-01" };

test("habit actions reject foreign writes, invalid goals and impossible schedules", async t => {
  const { a, b } = await setup(t);
  const x = actions(a), other = actions(b);
  assert.ok((await other.saveGroup(form({ name: "Private" }))).ok);
  assert.ok((await other.saveHabit(form(read))).ok);
  const { groups: [group], habits: [item], categories: [category] } = await getHabits(b);
  const invalid: Record<string, string>[] = [
    { id: item.id }, { groupId: group.id }, { categoryId: category.id }, { target: "0" },
    { frequency: "weekdays", days: "1,8" }, { frequency: "monthdays", days: "31,31" },
    { frequency: "interval", intervalDays: "0" }, { measure: "quantity", unit: "" },
    { step: "0" }, { startDate: "2027-02-29" },
  ];
  for (const patch of invalid) assert.equal((await x.saveHabit(form({ ...read, ...patch }))).ok, false);
  assert.equal((await x.changeGroup(group.id, "delete")).ok, false);
  assert.equal((await x.changeHabit(item.id, "delete")).ok, false);
  assert.deepEqual((await getHabits(b)).habits, [item]);
  assert.equal((await getHabits(a)).habits.length, 0);
});

test("goal edits retain snapshots, state changes preserve rows and delete cascades", async t => {
  const { a } = await setup(t);
  const x = actions(a);
  const fields = { ...read, frequency: "weekdays", days: "5,1,3" };
  assert.ok((await x.saveHabit(form(fields))).ok);
  const [row] = (await getHabits(a)).habits;
  const history = () => db.select().from(habitGoalHistory).where(eq(habitGoalHistory.habitId, row.id));
  assert.ok((await x.saveHabit(form({ ...fields, id: row.id, notes: "Books" }))).ok);
  assert.deepEqual(await history(), []);
  assert.ok((await x.saveHabit(form({ ...read, id: row.id, target: "120" }))).ok);
  const [previous] = await history();
  assert.equal(Number(previous.target), 210);
  assert.deepEqual(previous.days, [1, 3, 5]);
  for (const action of ["pause", "resume", "archive", "restore"] as const) {
    assert.ok((await x.changeHabit(row.id, action)).ok);
    const [item] = (await getHabits(a)).habits;
    assert.equal(Boolean(item.pausedAt), action === "pause");
    assert.equal(Boolean(item.archivedAt), action === "archive");
  }
  assert.ok((await x.changeHabit(row.id, "delete")).ok);
  assert.deepEqual((await getHabits(a)).habits, []);
  assert.deepEqual(await history(), []);
});

test("groups reorder, rename, reject duplicates and detach members without data loss", async t => {
  const { a } = await setup(t);
  const x = actions(a);
  for (const name of ["AM", "PM"]) assert.ok((await x.saveGroup(form({ name }))).ok);
  const [am, pm] = (await getHabits(a)).groups;
  assert.equal((await x.saveGroup(form({ id: am.id, name: "pm" }))).error, "duplicate");
  assert.ok((await x.saveGroup(form({ id: am.id, name: "Morning" }))).ok);
  assert.ok((await x.changeGroup(pm.id, "move", am.id)).ok);
  assert.deepEqual((await getHabits(a)).groups.map(g => g.name), ["PM", "Morning"]);
  assert.ok((await x.changeGroup(pm.id, "move")).ok);
  assert.equal((await getHabits(a)).groups[0].id, am.id);
  for (const name of ["Read", "Walk"]) assert.ok((await x.saveHabit(form({ ...read, groupId: am.id, name }))).ok);
  const [first] = (await getHabits(a)).habits;
  assert.ok((await x.changeHabit(first.id, "down")).ok);
  assert.ok((await x.changeGroup(am.id, "delete")).ok);
  assert.deepEqual((await getHabits(a)).habits.map(h => [h.name, h.groupId]), [["Walk", null], ["Read", null]]);
});

test("changing a goal keeps recorded quantities in their original unit", async t => {
  const { a } = await setup(t);
  const [row] = await db.insert(habits).values({ ...habit(a), unit: "km" }).returning();
  await db.insert(habitEntries).values({ habitId: row.id, date: row.startDate, amount: "1" });
  const save = (unit: string) => actions(a).saveHabit(form({ ...read, id: row.id, measure: "quantity", unit }));
  assert.equal((await save("m")).error, "locked");
  assert.ok((await save("km")).ok);
});
