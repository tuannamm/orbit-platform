import { HabitManager } from "@/components/habit-manager";
import { HabitTracker } from "@/components/habit-tracker";
import { getHabitEntries } from "@/lib/habit-entries";
import { trackerRange } from "@/lib/habit-schedule";
import Link from "next/link";
import { AppRefresh } from "@/components/app-refresh";
import { EmptyState } from "@/components/empty-state";
import { PageTabs } from "@/components/page-tabs";
import { getHabits } from "@/lib/habits";
import { getMessages } from "@/lib/i18n/server";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";
import { resolveActiveDate } from "@/lib/ui-dates";

export const metadata = { title: "Orbit Habits" };

export default async function HabitsPage({ searchParams }: PageProps<"/habits">) {
  const user = await requireUser();
  const today = localDate();
  const date = resolveActiveDate((await searchParams).date, today);
  const selected = date >= "1001-01-01" && date < "9999-01-01" ? date : today;
  const { from, to } = trackerRange(selected);
  const [data, entries, m] = await Promise.all([
    getHabits(user.id), getHabitEntries(user.id, from, to), getMessages(),
  ]);
  const active = data.habits.filter(habit => !habit.archivedAt && !habit.pausedAt);
  const labels = m.habits;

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
        { id: "today", label: labels.tracker, content: <HabitTracker data={data} today={today} selected={selected} entries={entries} /> },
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
