import { DayView } from "@/components/day-view";
import { getDay } from "@/lib/day";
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
  const data = await getDay(user.id, activeDate, now);
  return (
    <DayView
      contained
      data={data}
      initialNowMs={now.getTime()}
    />
  );
}
