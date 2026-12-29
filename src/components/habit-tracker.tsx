"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { getHabitEntries } from "@/lib/habit-entries";
import type { getHabitReviews } from "@/lib/habit-review";
import type { getHabits } from "@/lib/habits";
import { isHabitDue } from "@/lib/habit-schedule";
import { calendarHeading, formatMonthLabel, formatCalendarDayHeading, formatFullDateAria } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { addDaysIso, nextMondayIso, shiftMonthKey } from "@/lib/ui-dates";
import { EmptyState } from "./empty-state";
import { HabitCalendar } from "./habit-calendar";
import { HabitDetail } from "./habit-detail";
import type { Insight } from "./habit-insights";
import type { HabitRow } from "./habit-period-review";
import { HabitCell } from "./habit-cell";
import { HabitHistory } from "./habit-history";
import { NewHabit } from "./habit-form";
import { HabitIcon } from "./habit-icon";
import { HabitProgress } from "./habit-progress";

const viewKey = "orbit:habits:view";

export function HabitTracker({ data, today, selected, entries, reviews, days, insights }: {
  days: HabitRow[]; insights: Insight[];
  reviews: Awaited<ReturnType<typeof getHabitReviews>>;
  data: Awaited<ReturnType<typeof getHabits>>;
  today: string;
  selected: string;
  entries: Awaited<ReturnType<typeof getHabitEntries>>;
}) {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [filter, setFilter] = useState("");
  const [detail, setDetail] = useState("");
  const insight = insights.find(i => i.habit.id === detail);
  const [view, setView] = useState<"week" | "day" | "month">("week");
  const touch = useRef<React.Touch | null>(null);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(viewKey);
      if (saved === "day" || saved === "month") queueMicrotask(() => setView(saved));
    } catch { /* Storage may be unavailable. */ }
  }, []);

  function go(date: string) {
    if (pending || date === selected) return;
    start(() => router.replace(date === today ? "/habits" : `/habits?date=${date}`, { scroll: false }));
  }

  const weekly = view === "week";
  const monthly = view === "month";
  const chosen = monthly && days.some(r => r.habit.id === filter) ? filter : "";
  const shift = (step: number) => go(monthly ? shiftMonthKey(selected.slice(0,7),step) + "-01" : addDaysIso(selected, step * (weekly ? 7 : 1)));
  const monday = nextMondayIso(selected);
  const week = m.dates.pickerWeekdays.map((_, i) => addDaysIso(monday, i - 7));
  const dates = weekly ? week : [selected];
  const closed = new Map(reviews.map(r => [r.date, r]));
  const active = data.habits.filter(h => (!chosen || chosen === h.id) && (
    (!h.pausedAt && !h.archivedAt && dates.some(date => isHabitDue(h, date))) ||
    (monthly && days.some(r => r.habit.id === h.id && r.days.some(d => d.date === selected && d.amount !== null)))));
  const groups = [...data.groups, { id: null, name: m.habitManager.ungrouped }];
  const byHabit = new Map<string, typeof entries>();
  for (const entry of entries) {
    const list = byHabit.get(entry.habitId);
    if (list) list.push(entry);
    else byHabit.set(entry.habitId, [entry]);
  }

  return <section aria-busy={pending}
    onTouchStart={e => {
      touch.current = e.touches.length === 1 && !(e.target as Element).closest("dialog") ? e.touches[0] : null;
    }}
    onTouchEnd={e => {
      if (!touch.current) return;
      const dx = e.changedTouches[0].clientX - touch.current.clientX;
      const dy = e.changedTouches[0].clientY - touch.current.clientY;
      touch.current = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1);
    }}>
    <div className="flex items-center justify-between gap-1">
      <div className="flex rounded-xl bg-surface p-1">
        {(["week", "day", "month"] as const).map(mode => <button type="button" key={mode} aria-pressed={mode === view}
          className="min-h-10 cursor-pointer rounded-lg px-2 text-xs min-[360px]:px-3 min-[360px]:text-sm text-muted aria-pressed:bg-surface-2 aria-pressed:font-semibold aria-pressed:text-accent"
          onClick={() => {
            setView(mode);
            try { localStorage.setItem(viewKey, mode); } catch { /* Keep the in-memory selection. */ }
          }}>{m.habitForm[mode]}</button>)}
      </div>
      <button type="button" className="min-h-11 cursor-pointer px-1 text-sm font-medium text-accent" onClick={() => go(today)}>{m.dayTabs.today}</button>
      <NewHabit data={data} />
    </div>
    <div className="flex items-center justify-between">
      <button type="button" aria-label={m.calendarView.previousRange} className="grid size-11 cursor-pointer place-items-center" onClick={() => shift(-1)}><ChevronLeft size={20} /></button>
      <h2 aria-live="polite" className="text-center text-sm font-semibold">{monthly ? formatMonthLabel(selected.slice(0,7),locale) : weekly
        ? calendarHeading(week[0], week[6], today, "week", locale, true)
        : formatCalendarDayHeading(selected, today, locale)}</h2>
      <button type="button" aria-label={m.calendarView.nextRange} className="grid size-11 cursor-pointer place-items-center" onClick={() => shift(1)}><ChevronRight size={20} /></button>
    </div>
    {monthly ? <HabitCalendar rows={days} selected={selected} today={today} go={go} filter={chosen} choose={setFilter}/> :
    <div className="sticky top-0 z-10 grid grid-cols-7 border-b border-line bg-bg py-2">
      {week.map((date, i) => <button type="button" key={date} aria-label={formatFullDateAria(date, today, undefined, false, locale) + (closed.has(date) ? " · " + m.habitReview.closed : "")}
        aria-current={date === today ? "date" : undefined} aria-pressed={selected === date} onClick={() => go(date)}
        className="mx-auto w-full max-w-11 cursor-pointer rounded-xl py-1 text-muted aria-[current=date]:text-accent aria-pressed:bg-[var(--cat-violet-soft)] aria-pressed:text-accent">
        <span className="block text-xs">{m.dates.pickerWeekdays[i]}</span>
        <time dateTime={date} className="block font-semibold tabular-nums">{Number(date.slice(-2))}</time>
        <span className={`mx-auto block size-1 rounded-full ${closed.has(date) ? "bg-accent w-3" : date === today ? "bg-accent" : ""}`} />
      </button>)}
    </div>}
    {!active.length && <EmptyState label={m.habits.empty} />}
    {groups.map(group => {
      const rows = active.filter(h => h.groupId === group.id);
      if (!rows.length) return null;
      return <details key={group.id ?? "none"} open className="group mt-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-muted [&::-webkit-details-marker]:hidden">
          <ChevronDown size={16} className="shrink-0 -rotate-90 group-open:rotate-0" />
          <span className="wrap-anywhere">{group.name}</span>
          <span className="font-normal">{rows.length}</span>
        </summary>
        <ul className="space-y-2">
          {rows.map(habit => <li key={habit.id} className="rounded-2xl border border-line bg-surface py-3">
            <div className="flex items-center gap-1 px-2 min-[360px]:gap-3 min-[360px]:px-3">
              <HabitIcon icon={habit.icon} color={habit.color} />
              <div className="min-w-0 flex-1 space-y-1">
                <h3><button type="button" className="w-full text-left font-medium wrap-anywhere" aria-haspopup="dialog"
                  onClick={() => setDetail(habit.id)}>{habit.name}</button></h3>
                <HabitProgress confirmedZero={closed.get(selected)?.zeroIds.includes(habit.id)} habit={habit} date={selected} entries={byHabit.get(habit.id) ?? []} />
              </div>
              <HabitHistory reviews={reviews} habit={habit} today={today} selected={selected} entries={byHabit.get(habit.id) ?? []} />
              {!weekly && !habit.pausedAt && !habit.archivedAt && isHabitDue(habit, selected) && <HabitCell review={closed.get(selected)} key={selected} habit={habit} date={selected} today={today}
                entries={byHabit.get(habit.id)?.filter(e => e.date === selected) ?? []} />}
            </div>
            {weekly && <div className="mt-3 grid grid-cols-7 place-items-center">
              {week.map(date => isHabitDue(habit, date)
                ? <HabitCell review={closed.get(date)} key={date} habit={habit} date={date} today={today}
                  entries={byHabit.get(habit.id)?.filter(e => e.date === date) ?? []} />
                : <span key={date} aria-hidden className="h-px w-2 bg-line" />)}
            </div>}
          </li>)}
        </ul>
      </details>;
    })}
    {insight && <HabitDetail data={data} insight={insight} selected={selected} today={today}
      entries={byHabit.get(detail) ?? []} reviews={reviews} close={() => setDetail("")}/>}
    {active.some(h => h.measure === "check") && <p className="mt-4 text-center text-xs text-muted">{m.habitEntry.options}</p>}
  </section>;
}
