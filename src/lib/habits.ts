import { eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { habitGroups, habits } from "../db/schema.ts";
import { getCategories } from "./categories.ts";
import { formatLogError } from "./tasks.ts";

export async function getHabits(userId: string) {
  const [groups, rows, categories] = await Promise.all([
    db.select({ id: habitGroups.id, name: habitGroups.name, position: habitGroups.position })
      .from(habitGroups).where(eq(habitGroups.userId, userId))
      .orderBy(habitGroups.position, habitGroups.id),
    db.select({
      id: habits.id, name: habits.name, position: habits.position,
      groupId: habits.groupId, categoryId: habits.categoryId, archivedAt: habits.archivedAt,
      startDate: habits.startDate, target: habits.target, measure: habits.measure,
      direction: habits.direction, period: habits.period, unit: habits.unit,
    }).from(habits).where(eq(habits.userId, userId)).orderBy(habits.position, habits.id),
    getCategories(userId),
  ]);
  return { groups, habits: rows, categories };
}

export async function habitsResponse(getUser: () => Promise<{ id: string } | null | undefined>, load = getHabits) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const user = await getUser();
    if (!user) return new Response("Unauthorized", { status: 401, headers });
    return Response.json(await load(user.id), { headers });
  } catch (error) {
    console.error(formatLogError("habits", error));
    return new Response("Habits failed", { status: 500, headers });
  }
}
