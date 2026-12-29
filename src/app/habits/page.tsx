import { HabitManager } from "@/components/habit-manager";
import { NewHabit } from "@/components/habit-form";
import { HabitIcon } from "@/components/habit-icon";
import { isHabitDue } from "@/lib/habit-schedule";
import Link from "next/link";
import { AppRefresh } from "@/components/app-refresh";
import { EmptyState } from "@/components/empty-state";
import { PageTabs } from "@/components/page-tabs";
import { getHabits } from "@/lib/habits";
import { formatMonthLabel } from "@/lib/i18n/format";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";
import { addDaysIso, nextMondayIso } from "@/lib/ui-dates";

export const metadata = { title: "Orbit Habits" };

export default async function HabitsPage() {
  const user = await requireUser();
  const [data, m, locale] = await Promise.all([
    getHabits(user.id), getMessages(), getLocale(),
  ]);
  const { habits, groups, categories } = data;
  const today = localDate();
  const nextWeek = nextMondayIso(today);
  const active = habits.filter(habit => !habit.archivedAt && !habit.pausedAt);
  const labels = m.habits;
  const groupOrder = new Map(groups.map((group, index) => [group.id, index]));
  const rank = (id: string | null) => id ? groupOrder.get(id) ?? groups.length : groups.length;
  active.sort((a, b) => rank(a.groupId) - rank(b.groupId));

  function list(rows: typeof habits) {
    if (!rows.length) return <EmptyState label={labels.empty} />;
    return <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
      {rows.map(habit => {
        const group = groups.find(item => item.id === habit.groupId);
        const category = categories.find(item => item.id === habit.categoryId);
        return <li key={habit.id} className="flex items-center gap-3 px-4 py-3 wrap-anywhere">
          <HabitIcon icon={habit.icon} color={habit.color} />
          <div className="min-w-0">
            <p className="font-medium">{habit.name}</p>
            <p className="text-sm text-muted">{[labels[habit.direction], group?.name, category?.name].filter(Boolean).join(" · ")}</p>
          </div>
        </li>;
      })}
    </ul>;
  }

  const week = <>
    <section className="space-y-3">
      <div className="flex items-center justify-between"><h2 className="font-semibold">{formatMonthLabel(today.slice(0, 7), locale)}</h2><NewHabit data={data} /></div>
      <ol className="grid grid-cols-7 gap-1 text-center">
        {m.dates.pickerWeekdays.map((label, index) => {
          const date = addDaysIso(nextWeek, index - 7);
          return <li key={date} aria-current={date === today ? "date" : undefined}
            className="rounded-xl py-2 text-muted aria-[current=date]:bg-[var(--cat-violet-soft)] aria-[current=date]:text-accent">
            <span className="block text-xs">{label}</span>
            <time dateTime={date} className="mt-1 block font-semibold tabular-nums">{Number(date.slice(-2))}</time>
          </li>;
        })}
      </ol>
    </section>
    {list(active.filter(habit => isHabitDue(habit, today)))}
  </>;

  return (
    <main className="mx-auto min-h-dvh max-w-xl space-y-5 px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-8 [--accent:var(--cat-violet)]">
      <AppRefresh serverToday={today} />
      <header className="flex items-center justify-between border-b border-line pb-3">
        <h1 className="text-2xl font-semibold tracking-tight">Orbit <span className="text-accent">Habits</span></h1>
        <Link href="/" aria-label={m.launcher.apps} className="grid size-11 place-items-center rounded-xl bg-surface text-accent hover:bg-surface-2">
          <svg aria-hidden="true" className="size-5" viewBox="0 0 20 20" fill="currentColor">
            {[1, 11].flatMap(x => [1, 11].map(y => <rect key={x + "-" + y} x={x} y={y} width="7" height="7" rx="2" />))}
          </svg>
        </Link>
      </header>
      <PageTabs label="Orbit Habits" tabs={[
        { id: "today", label: m.dayTabs.today, content: week },
        { id: "habits", label: labels.title, content: <HabitManager data={data} /> },
        { id: "insights", label: labels.insights, content: active.length ? (
          <dl className="grid grid-cols-2 gap-3">
            {(["build", "limit"] as const).map(direction => (
              <div key={direction} className="rounded-xl border border-line bg-surface p-4">
                <dt className="text-sm text-muted">{labels[direction]}</dt>
                <dd className="mt-1 text-2xl font-semibold">{active.filter(h => h.direction === direction).length}</dd>
              </div>
            ))}
          </dl>
        ) : <EmptyState label={labels.noStats} /> },
      ]} />
    </main>
  );
}
