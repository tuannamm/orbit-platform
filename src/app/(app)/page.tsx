import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { taskColumns } from "@/lib/projects";
import { DayView } from "@/components/day-view";
import { getDay } from "@/lib/day";
import { getReview } from "@/lib/review";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";
import { resolveActiveDate } from "@/lib/ui-dates";

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const now = new Date();
  const today = localDate(now);
  const activeDate = resolveActiveDate(params.date, today);
  const [data, review, matrixTasks] = await Promise.all([
    getDay(user.id, activeDate, now),
    activeDate === today ? getReview(user.id, now) : Promise.resolve(null),
    activeDate === today ? db.select(taskColumns).from(tasks).where(and(eq(tasks.userId, user.id), isNull(tasks.deletedAt), isNull(tasks.completedAt))) : Promise.resolve([]),
  ]);
  return (
    <DayView
      contained
      data={data}
      matrixTasks={matrixTasks}
      initialNowMs={now.getTime()}
      review={review ? { userId: user.id, day: review.reviewDay, taskIds: review.tasks.map((task) => task.id) } : null}
    />
  );
}
