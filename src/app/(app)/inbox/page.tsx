import { and, desc, eq, isNull } from "drizzle-orm";
import { TaskList } from "@/components/task-list";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export default async function InboxPage() {
  const user = await requireUser();
  const rows = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, user.id), isNull(tasks.deletedAt), isNull(tasks.completedAt), isNull(tasks.plannedDate)))
    .orderBy(desc(tasks.createdAt));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="border-b-2 border-rule pb-3">
        <h1 className="text-2xl font-bold tracking-tight">Inbox</h1>
        <p className="mt-1 text-sm text-muted">Việc chưa xếp ngày. Chạm để chọn ngày làm hoặc giờ cụ thể.</p>
      </header>
      <TaskList
        title="Chưa xếp ngày"
        tasks={rows}
        today={localDate()}
        empty="Inbox trống. Nghĩ ra gì thì ghi vào ô phía trên."
      />
    </div>
  );
}
