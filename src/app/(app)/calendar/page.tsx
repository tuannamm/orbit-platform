import { CalendarView } from "@/components/calendar-view";
import { getCategories } from "@/lib/categories";
import { getRange } from "@/lib/calendar";
import { requireUser } from "@/lib/session";
import { localDate, localTimeMinutes } from "@/lib/tasks";
import { addDaysIso, buildMonthGrid, parseIsoDate, resolveActiveDate } from "@/lib/ui-dates";

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string | string[]; date?: string | string[] }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const now = new Date();
  const today = localDate(now);
  const date = resolveActiveDate(params.date, today);
  const view = params.view === "month" ? "month" : "week";
  const monday = addDaysIso(date, -((parseIsoDate(date).dayOfWeek + 6) % 7));
  const cells = buildMonthGrid(date.slice(0, 7), today);
  const from = view === "month" ? cells[0].iso : addDaysIso(monday, -1);
  const to = view === "month" ? cells[41].iso : addDaysIso(date > addDaysIso(monday, 4) ? date : addDaysIso(monday, 4), 3);
  const [items, categories] = await Promise.all([getRange(user.id, from, to), getCategories(user.id)]);
  return <CalendarView items={items} categories={categories} date={date} today={today} view={view} nowMinutes={localTimeMinutes(now)} />;
}
