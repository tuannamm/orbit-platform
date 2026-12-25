import { and, desc, eq, isNull } from "drizzle-orm";
import { TaskList } from "@/components/task-list";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export default async function InboxPage() {
  const user = await requireUser();
  const rows = await db.select().from(tasks)
    .where(and(eq(tasks.userId, user.id), isNull(tasks.completedAt), isNull(tasks.plannedDate)))
    .orderBy(desc(tasks.createdAt));

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-2xl font-semibold">Inbox</h1>
      <TaskList title="Chưa xếp ngày" tasks={rows} today={localDate()} empty="Inbox trống. Nghĩ ra gì thì ghi vào ô phía trên." />
    </div>
  );
}
