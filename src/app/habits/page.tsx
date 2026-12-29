import { HabitReview } from "@/components/habit-review";
import { getHabitReviews } from "@/lib/habit-review";
import { HabitManager } from "@/components/habit-manager";
import { HabitTracker } from "@/components/habit-tracker";
import { getHabitEntries } from "@/lib/habit-entries";
import { trackerRange } from "@/lib/habit-schedule";
import { OrbitBrand } from "@/components/orbit-brand";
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
  const [data, entries, reviews, m] = await Promise.all([
    getHabits(user.id), getHabitEntries(user.id, from, to), getHabitReviews(user.id, from, to), getMessages(),
  ]);
  const active = data.habits.filter(habit => !habit.archivedAt && !habit.pausedAt);
  const labels = m.habits;

  return (
    <div className="min-h-dvh [--accent:var(--cat-violet)]">
      <AppRefresh serverToday={today} />
      <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 max-w-xl items-center justify-between px-4">
          <h1><OrbitBrand app="Habits" label={m.launcher.apps} /></h1>
          <HabitReview key={selected} data={data} entries={entries} selected={selected} today={today}
            review={reviews.find(r => r.date === selected) ?? null} />
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-5 px-4 pt-4 pb-8">
        <PageTabs label="Orbit Habits" tabs={[
          { id: "today", label: labels.tracker, content: <HabitTracker reviews={reviews} data={data} today={today} selected={selected} entries={entries} /> },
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
    </div>
  );
}
