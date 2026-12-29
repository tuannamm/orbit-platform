import { eq } from "drizzle-orm";
import { accountWrite } from "../db/index.ts";
import { habits, habitGroups, habitEntries, habitReviews, habitSamples } from "../db/schema.ts";
import type { getHabitEntries } from "./habit-entries.ts";
import type { getHabitReviews } from "./habit-review.ts";
import type { Messages } from "./i18n/messages.ts";
import { addDaysIso } from "./ui-dates.ts";
import { vietnamInstant } from "./schedule.ts";

export async function seedHabits(userId: string, today: string, labels: Messages["habitStats"]) {
  const groups = labels.groups.map((name, position) => ({ id: crypto.randomUUID(), name, position }));
  const base = { userId, startDate: addDaysIso(today, -180), direction: "build", period: "day",
    unit: null, step: "1", groupId: groups[0].id } as const;
  const rows: (typeof habits.$inferInsert & { id: string })[] = [
    { ...base, id: crypto.randomUUID(), position: 0, name: labels.names[0], icon: "droplets", color: "blue", measure: "quantity", unit: "L", step: "0.25", target: "2" },
    { ...base, id: crypto.randomUUID(), position: 1, name: labels.names[1], icon: "footprints", color: "teal", measure: "duration", period: "week", step: "15", target: "150" },
    { ...base, id: crypto.randomUUID(), position: 2, name: labels.names[2], icon: "leaf", color: "orange", measure: "check", target: "1" },
    { ...base, id: crypto.randomUUID(), position: 3, name: labels.names[3], icon: "book-open", color: "violet", groupId: groups[1].id, measure: "duration", period: "month", step: "20", target: "600" },
    { ...base, id: crypto.randomUUID(), position: 4, name: labels.names[4], icon: "smartphone", color: "pink", groupId: groups[2].id, direction: "limit", measure: "duration", step: "5", target: "30" },
    { ...base, id: crypto.randomUUID(), position: 5, name: labels.names[5], icon: "coffee", color: "orange", groupId: groups[2].id, direction: "limit", measure: "check", target: "1" },
  ];
  const entries: Awaited<ReturnType<typeof getHabitEntries>> = [];
  const reviews: Awaited<ReturnType<typeof getHabitReviews>> = [];
  const habitIds = rows.map(h => h.id);
  for (let i = 180; i >= 0; i--) {
    const date = addDaysIso(today, -i);
    const zeroIds: string[] = [];
    const values = [i ? 1.5 + ((i * 13) % 11) / 4 : 0.75, 15 + (i * 3 % 5) * 5, 1, 10 + i % 6 * 5, 10 + i % 6 * 5, 1];
    habitIds.forEach((habitId, n) => {
      if (!i && (n > 1 || vietnamInstant(date, 390 + n * 30) > new Date())) return;
      if (i && (i + n) % 11 === 0) { zeroIds.push(habitId); return; }
      const amount = (i + n) % 17 === 7 ? 0 : values[n];
      entries.push({ id: crypto.randomUUID(), habitId, date, amount: String(amount),
        recordedAt: vietnamInstant(date, 390 + n * 30), note: null });
    });
    if (i) reviews.push({ date, zeroIds, habitIds, note: "", closedAt: vietnamInstant(date, 1320) });
  }
  return accountWrite(userId, async tx => {
    for (const table of [habits, habitGroups, habitReviews, habitSamples]) {
      if ((await tx.select({ id: table.userId }).from(table).where(eq(table.userId, userId)).limit(1)).length)
        throw Error("Habits workspace must be empty");
    }
    await tx.insert(habitGroups).values(groups.map(g => ({ ...g, userId })));
    await tx.insert(habits).values(rows);
    await tx.insert(habitEntries).values(entries);
    await tx.insert(habitReviews).values(reviews.map(r => ({ ...r, userId })));
    await tx.insert(habitSamples).values({ userId, habitIds, groupIds: groups.map(g => g.id) });
    return { groups: groups.length, habits: habitIds.length, entries: entries.length, reviews: reviews.length };
  });
}
