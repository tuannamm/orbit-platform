"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { saveReflection } from "@/app/habits/actions";
import type { getReflections } from "@/lib/habit-reflections";
import type { getHabitReviews } from "@/lib/habit-review";
import type { getHabits } from "@/lib/habits";
import { type habitDays, type Period, periodRange, summarizePeriod } from "@/lib/habit-period";
import { isYesNoHabit } from "@/lib/habit-schedule";
import { addDaysIso } from "@/lib/ui-dates";
import { calendarHeading, formatDayMonth, formatMonthLabel } from "@/lib/i18n/format";
import { useMessages, useLocale } from "@/lib/i18n/provider";
import { NOTES_MAX } from "@/lib/tasks";
import { HabitIcon } from "./habit-icon";
import { EmptyState } from "./empty-state";

export type HabitRow = { habit: Awaited<ReturnType<typeof getHabits>>["habits"][number]; days: ReturnType<typeof habitDays> };

export function HabitPeriodReview({ rows, selected, today, reviews, reflections }: {
  rows: HabitRow[]; selected: string; today: string;
  reviews: Awaited<ReturnType<typeof getHabitReviews>>;
  reflections: Awaited<ReturnType<typeof getReflections>>;
}) {
  const m = useMessages();
  const t = m.habitPeriod;
  const locale = useLocale();
  const router = useRouter();
  const period: Period = useSearchParams().get("period") === "month" ? "month" : "week";
  const [pending, transition] = useTransition();
  const [draft, setDraft] = useState<{ key: string; text: string; revision: string } | null>(null);
  const [message, setMessage] = useState("");
  const { start, end, next } = periodRange(selected, period);
  const key = period + start;
  const saved = reflections.find(r => r.period === period);
  const note = draft?.key === key ? draft.text : saved?.note ?? "";
  const closed = reviews.filter(r => r.date >= start && r.date <= end);
  const daily = closed.filter(r => r.note);
  const results = rows.map(({ habit, days }) => ({ habit, ...summarizePeriod(days, period, selected, today) })).filter(r => r.due);
  const logged = new Set(rows.flatMap(r => r.days.filter(d => d.date >= start && d.date <= end && d.amount !== null).map(d => d.date)));
  function move(date: string, mode: Period = period) {
    if (pending || (note !== (saved?.note ?? "") && !window.confirm(t.discard))) return;
    setDraft(null);
    setMessage("");
    const url = new URL(window.location.href);
    if (mode === "month") url.searchParams.set("period", mode);
    else url.searchParams.delete("period");
    if (date === selected) window.history.replaceState(null, "", url);
    else {
      if (date === today) url.searchParams.delete("date");
      else url.searchParams.set("date", date);
      transition(() => router.replace(url.pathname + url.search, { scroll: false }));
    }
  }
  function save() {
    const form = new FormData();
    form.set("period", period);
    form.set("start", start);
    form.set("note", note);
    form.set("revision", draft?.key === key ? draft.revision : saved?.revision ?? "");
    transition(async () => {
      try {
        const result = await saveReflection(form);
        if (result.ok) { setDraft(null); setMessage(t.saved); }
        else setMessage(result.error === "stale" ? m.habitReview.changed : m.errors.save);
      } catch { setMessage(m.errors.save); }
    });
  }

  return <section className="space-y-3 tabular-nums" aria-busy={pending}>
    <div className="flex items-center justify-between">
      <div className="flex rounded-xl bg-surface p-1">
        {(["week","month"] as const).map(mode => <button key={mode} type="button" aria-pressed={mode === period}
          className="min-h-10 rounded-lg px-4 text-sm text-muted aria-pressed:bg-surface-2 aria-pressed:text-accent"
          onClick={() => { if (mode !== period) move(selected, mode); }}>{m.habitForm[mode]}</button>)}
      </div>
      <button type="button" className="min-h-11 text-sm font-medium text-accent" onClick={() => move(today)}>{t.current}</button>
    </div>
    <div className="flex items-center justify-between">
      <button type="button" className="row-toggle" aria-label={m.calendarView.previousRange} onClick={() => move(addDaysIso(start,-1))}><ChevronLeft size={18}/></button>
      <h2 className="text-sm font-semibold" aria-live="polite">{period === "month" ? formatMonthLabel(start.slice(0,7), locale) : calendarHeading(start,end,today,period,locale,true)}</h2>
      <button type="button" className="row-toggle disabled:opacity-30" disabled={next > today} aria-label={m.calendarView.nextRange} onClick={() => move(next)}><ChevronRight size={18}/></button>
    </div>
    {!results.length ? <EmptyState label={m.habits.noStats}/> : <>
      <dl className="grid grid-cols-2 divide-x divide-line rounded-xl border border-line bg-surface py-3 text-center">
        {[[t.days,logged.size],[t.closed,closed.length]].map(([label,n]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="text-xl font-semibold text-accent">{n}</dd></div>)}
      </dl>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface px-3">
        {results.map(r => {
          const h = r.habit;
          const unit = h.measure === "duration" ? m.habitManager.minutes : h.unit;
          const value = r.logged ? h.measure === "check" ? m.habitManager.times(r.total) : r.total.toLocaleString(locale) + " " + unit : "–";
          const result = r.goal ? [r.status && m.habitReview[r.status], (r.goal.limit ? "≤ " : "≥ ") + r.goal.target.toLocaleString(locale) + (unit ? " " + unit : "") + "/" + m.habitManager[period]]
            : [r.met + r.missed > 0 && t.hit(r.met, r.met + r.missed)];
          const missing = r.due - r.logged - r.skipped;
          return <li key={h.id} className="flex items-center gap-2 py-3">
            <HabitIcon icon={h.icon} color={h.color}/>
            <div className="min-w-0 flex-1 wrap-anywhere">
              <div className="flex flex-wrap justify-between gap-x-2 text-sm font-medium"><span>{h.name}</span>{!isYesNoHabit(h) && <span>{value}</span>}</div>
              <p className="mt-1 text-xs text-muted">{[...result, r.logged && t.logged + " " + r.logged + "/" + r.due,
                r.skipped && t.skipped + " " + r.skipped, missing && t.missing + " " + missing].filter(Boolean).join(" · ")}</p>
            </div>
          </li>;
        })}
      </ul>
    </>}
    {!!daily.length && <details className="text-sm"><summary className="cursor-pointer py-2">{t.daily} · {daily.length}</summary>
      {daily.map(r => <p key={r.date} className="mb-2 whitespace-pre-wrap wrap-anywhere"><span className="text-muted">{formatDayMonth(r.date,locale)} · </span>{r.note}</p>)}
    </details>}
    {start <= today && <div className="space-y-2">
      <textarea className="field w-full" rows={3} maxLength={NOTES_MAX} aria-label={t.note} placeholder={t.note} disabled={pending}
        value={note} onChange={e => { setDraft({key, text: e.target.value, revision: draft?.key === key ? draft.revision : saved?.revision ?? ""}); setMessage(""); }}/>
      <div className="flex items-center justify-end gap-3">
        <span role="status" className="text-sm text-muted">{message}</span>
        <button type="button" className="button button-primary px-6" onClick={save} disabled={pending || note.trim() === (saved?.note ?? "")}>{m.habitManager.save}</button>
      </div>
    </div>}
  </section>;
}
