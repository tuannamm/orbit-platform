// Run with a local DATABASE_URL after creating habits@example.test via npm run user:create.
import { eq } from "drizzle-orm";
import { habits, habitGroups, habitEntries, user } from "../src/db/schema.ts";
import { addDaysIso } from "../src/lib/ui-dates.ts";
import { localDate } from "../src/lib/tasks.ts";
import { vietnamInstant } from "../src/lib/schedule.ts";

const url = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
const { db } = await import("../src/db/index.ts");
const today = localDate();
try {
  await db.transaction(async tx => {
    const [owner] = await tx.select().from(user).where(eq(user.email, "habits@example.test")).for("update");
    if (!owner) throw Error("Create habits@example.test first");
    const userId = owner.id;
    if ((await tx.select().from(habits).where(eq(habits.userId, userId)).limit(1)).length) throw Error("Demo account already has habits");
    const groups = await tx.insert(habitGroups).values(["Buổi sáng", "Tập trung", "Hạn chế"].map((name, position) => ({ userId, name, position }))).returning();
    const base = { userId, direction: "build", period: "day", startDate: addDaysIso(today, -42), groupId: groups[0].id } as const;
    const rows = await tx.insert(habits).values([
      { ...base, name: "Uống nước", icon: "droplets", color: "blue", measure: "quantity", unit: "L", step: "0.25", target: "2" },
      { ...base, name: "Chạy bộ", icon: "footprints", color: "teal", position: 1, measure: "duration", period: "week", step: "15", target: "150" },
      { ...base, name: "Thiền", icon: "leaf", color: "orange", position: 2, measure: "check", target: "1" },
      { ...base, name: "Đọc sách", icon: "book-open", groupId: groups[1].id, measure: "duration", period: "month", step: "20", target: "600" },
      { ...base, name: "Mạng xã hội", icon: "smartphone", color: "pink", groupId: groups[2].id, direction: "limit", measure: "duration", step: "5", target: "30" },
      { ...base, name: "Cà phê", icon: "coffee", color: "orange", groupId: groups[2].id, position: 1, direction: "limit", measure: "check", target: "1" },
    ]).returning();
    const entries: (typeof habitEntries.$inferInsert)[] = [];
    for (let day = 0; day <= 42; day++) {
      const date = addDaysIso(today, -day);
      rows.forEach((row, i) => {
        if ((!day && i > 1) || (day + i) % 7 === 6) return;
        const amount = [day ? 1.5 + day % 3 / 4 : 0.75, 20 + day % 4 * 5, 1, 15 + day % 4 * 5, 10 + day % 5 * 7, 1][i];
        const recordedAt = vietnamInstant(date, [390, 445, 490, 810, 1080, 540][i]);
        if (recordedAt > new Date()) return;
        entries.push({ habitId: row.id, date, recordedAt, amount: String(day % 9 === 3 ? 0 : amount),
          note: day % 9 === 3 ? "Nghỉ một ngày" : i === 1 && day % 3 === 0 ? "Chạy nhẹ quanh công viên" : null });
      });
    }
    await tx.insert(habitEntries).values(entries);
    console.log(groups.length, "groups,", rows.length, "habits,", entries.length, "entries");
  });
} finally {
  await db.$client.end();
}
