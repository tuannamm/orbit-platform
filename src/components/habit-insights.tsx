"use client";

import { isYesNoHabit } from "@/lib/habit-schedule";
import { useState } from "react";
import type { habitInsights } from "@/lib/habit-insights";
import type { getHabits } from "@/lib/habits";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { formatCompactDate } from "@/lib/i18n/format";
import { EmptyState } from "./empty-state";
import { HabitIcon } from "./habit-icon";

export type Insight = ReturnType<typeof habitInsights> & { habit: Awaited<ReturnType<typeof getHabits>>["habits"][number] };

export function HabitInsights({ insights, embedded }: { insights: Insight[]; embedded?: boolean }) {
  const [id, setId] = useState("");
  const [date, setDate] = useState("");
  const m = useMessages();
  const locale = useLocale();
  const t = m.habitStats;
  const row = insights.find(r => r.habit.id === id) ?? insights[0];
  if (!row) return <EmptyState label={m.habits.noStats} />;
  const { habit, current, best, met, missed, days, bars } = row;
  const binary = isYesNoHabit(habit);
  const count = met + missed;
  const streak = (n: number) => binary ? t.streakDays(n) : n;
  const unit = habit.measure === "duration" ? m.habitManager.minutes : habit.unit;
  const amount = (n: number) => habit.measure === "check" ? m.habitManager.times(n) : n.toLocaleString(locale) + " " + unit;
  const peak = Math.max(1, ...bars.map(b => Math.max(b.target, b.total ?? 0)));
  const max = Math.max(0.001, ...days.map(day => day.amount ?? 0));
  const selected = days.find(d => d.date === date) ?? days[days.length - 1];
  function detail(day: typeof selected) {
    const label = !day.due ? t.off : binary ? m.habitResult[day.result] : day.skip ? m.habitEntry.skipped : day.amount === null ? m.habitReview.missing : amount(day.amount);
    return formatCompactDate(day.date, locale) + " · " + label;
  }

  return <div className="space-y-4 tabular-nums">
    {!embedded && <div className="flex items-center gap-3">
      <HabitIcon icon={habit.icon} color={habit.color} />
      <select className="field min-w-0 flex-1 font-medium" value={habit.id} aria-label={m.habits.title}
        onChange={e => { setId(e.target.value); setDate(""); }}>
        {insights.map(({ habit: h }) => <option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
    </div>}
    <section className="rounded-2xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted">
        <span>{t.range}</span><span>{binary ? m.habitForm.yesNo : <>{habit.direction === "limit" ? "≤" : "≥"} {amount(Number(habit.target))}/{m.habitManager[habit.period]}</>}</span>
      </div>
      <dl className="my-4 grid grid-cols-3 divide-x divide-line text-center">
        {[[t.rate, count ? Math.round(100 * met / count) + "%" : "–"], [t.current, streak(current)], [t.best, streak(best)]].map(([label, value]) =>
          <div key={label} className="flex flex-col-reverse gap-1">
            <dt className="text-xs text-muted">{label}</dt><dd className="text-xl font-semibold text-accent">{value}</dd>
          </div>)}
      </dl>
      <p className="text-center text-xs text-muted">{t.counted(met, count, m.habitManager[habit.period])}</p>
      {habit.direction === "limit" && <p className="mt-2 text-xs text-muted">{t.limit}</p>}
    </section>
    <section className="rounded-2xl border border-line bg-surface p-3">
      <h2 className="text-sm font-semibold">{t.chart[habit.period]}</h2>
      <div className="mt-4 flex gap-1">
        {bars.map(b => <div key={b.date} className="min-w-0 flex-1 text-center text-xs" title={formatCompactDate(b.date, locale)}>
          {binary ? <div className={`my-2 text-lg ${b.success ? "text-cat-teal" : b.fail ? "text-danger" : "text-muted"}`}>
            {b.success ? "✓" : b.fail ? "✕" : "–"}
          </div> : <>
          <div className="truncate">{b.total === null ? "–" : b.total.toLocaleString(locale, { notation: "compact", maximumFractionDigits: 2 })}</div>
          <div className="relative my-2 flex h-24 items-end justify-center rounded-md bg-bg">
            {b.total !== null && <div className={`w-3/5 rounded-t-md ${b.fail ? "bg-danger" : b.success ? "bg-accent" : "bg-cat-slate"}`}
              style={{ height: Math.max(2, b.total / peak * 100) + "%" }} />}
            <span className="absolute inset-x-0 border-t border-dashed border-muted" style={{ bottom: b.target / peak * 100 + "%" }} />
          </div>
          </>}
          <time dateTime={b.date} className="text-muted max-[370px]:text-[10px]">
            {habit.period === "month" ? b.date.slice(5, 7) : <>{b.date.slice(8)}<span className={habit.period === "day" ? "max-[370px]:hidden" : ""}>/{Number(b.date.slice(5, 7))}</span></>}
          </time>
        </div>)}
      </div>
    </section>
    <section className="rounded-2xl border border-line bg-surface p-3">
      <h2 className="text-sm font-semibold">{t.activity}</h2>
      <div className="mt-3 grid grid-flow-col grid-rows-7 gap-1 [grid-template-columns:auto_repeat(12,minmax(0,1fr))]">
        {m.dates.pickerWeekdays.map((day, i) => <span key={i} className="self-center pr-1 text-xs text-muted">{i % 2 ? "" : day}</span>)}
        {days.map(day => <button type="button" key={day.date} aria-label={detail(day)} title={detail(day)}
          aria-pressed={day.date === selected.date} onClick={() => setDate(day.date)}
          className="relative aspect-square rounded-[4px] bg-line aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-accent">
          {binary && day.result === "met" && <span className="absolute inset-0 rounded-[4px] bg-cat-teal" />}
          {binary && day.result === "missed" && <span className="absolute inset-0 rounded-[4px] bg-danger" />}
          {!binary && day.amount !== null && !day.skip && <span className="absolute inset-0 rounded-[4px] bg-accent" style={{ opacity: 0.2 + 0.8 * day.amount / max }} />}
          {day.skip && <span className="absolute inset-x-1 top-1/2 h-px bg-muted" />}
        </button>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span aria-live="polite">{detail(selected)}</span>
        {binary ? <span className="flex gap-2"><span className="text-cat-teal">{m.habitResult.met}</span><span className="text-danger">{m.habitResult.missed}</span></span>
          : <span className="flex items-center gap-1">{t.low}{[0.2,0.5,0.8,1].map(opacity =>
          <span key={opacity} className="size-2 rounded-sm bg-accent" style={{ opacity }} />)}{t.high}</span>}
      </div>
    </section>
  </div>;
}
