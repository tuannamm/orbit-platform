import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "../db/index.ts";
import { habitGroups, habitReflections, habitReviews, habitSamples, habits } from "../db/schema.ts";
import { ValidationError } from "./tasks.ts";

export async function clearHabitData(tx: Tx, userId: string, mode: "sample" | "all") {
  if (mode === "all") {
    await tx.delete(habitReflections).where(eq(habitReflections.userId, userId));
    await tx.delete(habitReviews).where(eq(habitReviews.userId, userId));
    await tx.delete(habits).where(eq(habits.userId, userId));
    await tx.delete(habitGroups).where(eq(habitGroups.userId, userId));
  } else if (mode === "sample") {
    const [sample] = await tx.select().from(habitSamples).where(eq(habitSamples.userId, userId));
    if (!sample) return;
    const ids = sql`${sql.param(sample.habitIds, habitSamples.habitIds)}::uuid[]`;
    const matching = and(eq(habitReviews.userId, userId), sql`${habitReviews.habitIds} && ${ids}`);
    await tx.delete(habitReviews).where(and(matching, sql`${habitReviews.habitIds} <@ ${ids}`));
    await tx.update(habitReviews).set({
      habitIds: sql`array(select id from unnest(${habitReviews.habitIds}) id where id <> all(${ids}))`,
      zeroIds: sql`array(select id from unnest(${habitReviews.zeroIds}) id where id <> all(${ids}))`,
    }).where(matching);
    await tx.delete(habits).where(and(eq(habits.userId, userId), inArray(habits.id, sample.habitIds)));
    // Keep a sample group if the user added a personal habit to it.
    await tx.delete(habitGroups).where(and(eq(habitGroups.userId, userId), inArray(habitGroups.id, sample.groupIds),
      sql`not exists (select 1 from habits h where h.group_id = ${habitGroups.id})`));
  } else throw new ValidationError("formInvalid");
  await tx.delete(habitSamples).where(eq(habitSamples.userId, userId));
}
