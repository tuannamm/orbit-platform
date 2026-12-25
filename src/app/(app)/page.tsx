import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { TaskList } from "@/components/task-list";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { groupTasks, localDate, TIME_ZONE } from "@/lib/tasks";

export default async function TodayPage() {
  const user = await requireUser();
  const today = localDate();
  const rows = await db.select().from(tasks).where(and(
    eq(tasks.userId, user.id),
    or(isNull(tasks.completedAt), sql`(${tasks.completedAt} at time zone ${TIME_ZONE})::date = ${today}`),
  )).orderBy(asc(sql`coalesce(${tasks.plannedDate}, ${tasks.dueDate})`), asc(tasks.createdAt));
  const groups = groupTasks(rows, today);

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-2xl font-semibold">Hôm nay</h1>
        <p className="text-muted">
          {new Date().toLocaleDateString("vi-VN", { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" })}
        </p>
      </header>
      {groups.overdue.length > 0 && <TaskList title="Quá hạn" tasks={groups.overdue} today={today} />}
      <TaskList title="Cần làm" tasks={groups.today} today={today} empty="Chưa có việc nào cho hôm nay. Mở Inbox để chọn việc." />
      {groups.upcoming.length > 0 && <TaskList title="Sắp tới" tasks={groups.upcoming} today={today} />}
      {groups.done.length > 0 && <TaskList title="Đã xong hôm nay" tasks={groups.done} today={today} />}
    </div>
  );
}
