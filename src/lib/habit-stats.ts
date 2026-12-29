import { and, between, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { habitEntries as logs, habitGoalHistory as goals, habitReviews, habitSamples, habits } from "../db/schema.ts";
import { insightsStart } from "./habit-insights.ts";
import { vietnamInstant } from "./schedule.ts";
import { localDate } from "./tasks.ts";

export async function getHabitStats(userId: string, today: string, historyFrom = today) {
  const from = insightsStart(today);
  const [entries, reviews, history, [samples]] = await Promise.all([
    db.select({ habitId: logs.habitId, date: logs.date, amount: sql<string>`sum(${logs.amount})::text` })
      .from(logs).innerJoin(habits, eq(habits.id, logs.habitId))
      .where(and(eq(habits.userId, userId), between(logs.date, from, today))).groupBy(logs.habitId, logs.date),
    db.select({ date: habitReviews.date, zeroIds: habitReviews.zeroIds, habitIds: habitReviews.habitIds })
      .from(habitReviews).where(and(eq(habitReviews.userId, userId), between(habitReviews.date, from, today))),
    db.select({ goal: goals }).from(goals).innerJoin(habits, eq(habits.id, goals.habitId))
      .where(and(eq(habits.userId, userId), gte(goals.replacedAt, vietnamInstant(historyFrom < from ? historyFrom : from, 0)))).orderBy(goals.replacedAt),
    db.select({ ids: habitSamples.habitIds }).from(habitSamples).where(eq(habitSamples.userId, userId)),
  ]);
  return { samples: samples?.ids ?? [], entries, reviews, history: history.map(({ goal }) => ({ ...goal, until: localDate(goal.replacedAt) })) };
}
