import type { getHabitEntries } from "@/lib/habit-entries";
import type { getHabits } from "@/lib/habits";
import { habitTotal, isHabitDue, isYesNoHabit, yesNoStatus } from "@/lib/habit-schedule";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { formatDayMonth } from "@/lib/ui-dates";

export function HabitProgress({ habit, date, entries, confirmedZero }: {
  confirmedZero?: boolean;
  habit: Awaited<ReturnType<typeof getHabits>>["habits"][number];
  date: string;
  entries: Awaited<ReturnType<typeof getHabitEntries>>;
}) {
  const { habitManager: m, habitResult, habitStats } = useMessages();
  const locale = useLocale();
  const { period, direction, measure } = habit;
  const total = habitTotal(period, date, entries);
  const target = Number(habit.target);
  const limit = direction === "limit";
  const exceeded = limit && total > target;
  const unit = measure === "duration" ? m.minutes : habit.unit;
  const goal = measure === "check" ? m.times(target) : [target.toLocaleString(locale), unit].join(" ");
  const skipped = period === "day" && entries.some(e => e.date === date && Number(e.amount) === 0);
  if (isYesNoHabit(habit)) {
    const status = yesNoStatus(direction, total, skipped, confirmedZero);
    const off = status === "missing" && !isHabitDue(habit, date);
    return <p className="text-xs tabular-nums text-muted">
      {formatDayMonth(date, locale)} · <span className={status === "met" ? "text-cat-teal" : status === "missed" ? "text-danger" : ""}>
        {off ? habitStats.off : habitResult[status]}
      </span>
    </p>;
  }
  const blank = skipped || (limit && !total && !confirmedZero) || (period === "day" && !isHabitDue(habit, date));
  const value = blank ? "–" : total.toLocaleString(locale);
  const caption = period === "day" ? formatDayMonth(date, locale) : m[period];
  return <>
    <p className={`text-xs tabular-nums wrap-anywhere ${exceeded ? "text-danger" : "text-muted"}`}>
      {caption} · {value} / {limit ? "≤ " : ""}{goal}
    </p>
    {period !== "day" && <div aria-hidden className="h-1 overflow-hidden rounded-full bg-line">
      <div className={`h-full rounded-full ${exceeded ? "bg-danger" : "bg-accent"}`}
        style={{ width: (target ? Math.min(100, total / target * 100) : total ? 100 : 0) + "%" }} />
    </div>}
  </>;
}
