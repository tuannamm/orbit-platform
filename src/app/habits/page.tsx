import { HabitPeriodReview } from "@/components/habit-period-review";
import { habitDays } from "@/lib/habit-period";
import { getReflections } from "@/lib/habit-reflections";
import { HabitReview } from "@/components/habit-review";
import { getHabitReviews } from "@/lib/habit-review";
import { HabitManager } from "@/components/habit-manager";
import { HabitTracker } from "@/components/habit-tracker";
import { getHabitEntries } from "@/lib/habit-entries";
import { reviewRange, trackerRange } from "@/lib/habit-schedule";
import { OrbitBrand } from "@/components/orbit-brand";
import { AppRefresh } from "@/components/app-refresh";
import { HabitInsights } from "@/components/habit-insights";
import { getHabitStats } from "@/lib/habit-stats";
import { habitInsights } from "@/lib/habit-insights";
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
  const range = reviewRange(selected, today);
  const [data, entries, reviews, stats, reflections, m] = await Promise.all([
    getHabits(user.id), getHabitEntries(user.id, range.from, range.to), getHabitReviews(user.id, range.from, range.to), getHabitStats(user.id, today, from), getReflections(user.id, selected), getMessages(),
  ]);
  const insights = data.habits.map(habit => ({
    habit, ...habitInsights(habit, today, stats.entries.filter(e => e.habitId === habit.id), stats.reviews,
      stats.history.filter(g => g.habitId === habit.id)),
  }));
  const rank = new Map(data.groups.map((g,i) => [g.id, i]));
  const groupOrder = (id: string | null) => id ? rank.get(id) ?? rank.size : rank.size;
  const days = data.habits.map(habit => ({
    habit, days: habitDays(habit, entries.filter(e => e.habitId === habit.id), reviews,
      stats.history.filter(g => g.habitId === habit.id), from, to, today),
  })).sort((a,b) => groupOrder(a.habit.groupId) - groupOrder(b.habit.groupId));
  const labels = m.habits;

  return (
    <div className="min-h-dvh [--accent:var(--cat-violet)]">
      <AppRefresh serverToday={today} />
      <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 max-w-xl items-center justify-between px-4">
          <h1><OrbitBrand app="Habits" label={m.launcher.apps} /></h1>
          <HabitReview key={selected + today} data={data} entries={entries} selected={selected} today={today} reviews={reviews} />
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-5 px-4 pt-4 pb-8">
        <PageTabs label="Orbit Habits" tabs={[
          { id: "today", label: labels.tracker, content: <HabitTracker days={days} insights={insights} reviews={reviews} data={data} today={today} selected={selected} entries={entries} /> },
          { id: "habits", label: labels.title, content: <HabitManager insights={insights} entries={entries} reviews={reviews} selected={selected} today={today} data={data} samples={stats.samples} /> },
          { id: "review", label: m.habitPeriod.review, content: <HabitPeriodReview rows={days} selected={selected} today={today} reviews={reviews} reflections={reflections} /> },
          { id: "insights", label: labels.insights, content: <HabitInsights insights={insights.filter(r => !r.habit.pausedAt && !r.habit.archivedAt)} /> },
        ]} />
      </main>
    </div>
  );
}
