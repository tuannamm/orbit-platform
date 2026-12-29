// Local demo account only. Existing data is never replaced.
import { eq } from "drizzle-orm";
import { user } from "../src/db/schema.ts";
import { vi } from "../src/lib/i18n/vi.ts";
import { localDate } from "../src/lib/tasks.ts";

const url = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) throw Error("Local database required");
const { db } = await import("../src/db/index.ts");
const { seedHabits } = await import("../src/lib/habit-demo.ts");
try {
  const [owner] = await db.select().from(user).where(eq(user.email, "habits@example.test"));
  if (!owner) throw Error("Create habits@example.test first");
  console.log(await seedHabits(owner.id, localDate(), vi.habitStats));
} finally {
  await db.$client.end();
}
