"use client";

import { useRef, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, History, X } from "lucide-react";
import { habitMonth } from "@/app/habits/actions";
import type { getHabitEntries } from "@/lib/habit-entries";
import type { getHabitReviews } from "@/lib/habit-review";
import { isYesNoHabit, yesNoStatus } from "@/lib/habit-schedule";
import { historyRows } from "@/lib/habit-review-state";
import type { getHabits } from "@/lib/habits";
import { formatDayMonth, formatMonthLabel, formatTime } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { shiftMonthKey } from "@/lib/ui-dates";
import { EmptyState } from "./empty-state";

export function HabitHistory({ habit, selected, today, entries, reviews }: {
  reviews: Awaited<ReturnType<typeof getHabitReviews>>;
  habit: Awaited<ReturnType<typeof getHabits>>["habits"][number];
  selected: string; today: string; entries: Awaited<ReturnType<typeof getHabitEntries>>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const m = useMessages();
  const locale = useLocale();
  const [page, setPage] = useState<{ month: string; rows: Awaited<ReturnType<typeof habitMonth>> } | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  const month = page?.month ?? selected.slice(0, 7);
  const title = m.habitEntry.history + " · " + habit.name;
  const unit = habit.measure === "duration" ? m.habitManager.minutes : habit.unit;
  function move(delta: number) {
    const next = shiftMonthKey(month, delta);
    setError(false);
    start(async () => {
      try {
        const rows = await habitMonth(habit.id, next);
        dialog.current?.scrollTo(0, 0);
        setPage({ month: next, rows });
      } catch { setError(true); }
    });
  }
  return <>
    <button type="button" className="row-toggle shrink-0 text-muted" aria-label={title} onClick={() => {
      const month = selected.slice(0, 7);
      setPage({ month, rows: historyRows(entries, reviews, habit.id).filter(e => e.date.startsWith(month)) });
      setError(false);
      dialog.current?.showModal();
      dialog.current?.scrollTo(0, 0);
    }}><History size={18} /></button>
    <dialog ref={dialog} aria-label={title} className="m-auto max-h-[85dvh] w-[min(92vw,28rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-4 pb-3 text-ink backdrop:bg-black/50">
      <div className="sticky top-0 border-b border-line bg-bg pt-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold wrap-anywhere">{habit.name}</h2>
          <button type="button" className="row-toggle shrink-0" aria-label={m.habitManager.close} onClick={() => dialog.current?.close()}><X size={18}/></button>
        </div>
        <div className="flex items-center justify-between text-sm">
          <button type="button" className="row-toggle" aria-label={m.calendarView.previousRange} disabled={pending || month <= "1000-01"} onClick={() => move(-1)}><ChevronLeft size={18}/></button>
          <span aria-live="polite">{formatMonthLabel(month, locale)}</span>
          <button type="button" className="row-toggle" aria-label={m.calendarView.nextRange} disabled={pending || month >= today.slice(0, 7)} onClick={() => move(1)}><ChevronRight size={18}/></button>
        </div>
      </div>
      {error && <p role="alert">{m.errors.load}</p>}
      {page && !page.rows.length && <EmptyState label={m.habits.noStats} />}
      <ul className="divide-y divide-line text-sm aria-busy:opacity-50" aria-busy={pending}>
        {(page?.rows ?? []).slice().reverse().map(entry => {
          const n = Number(entry.amount);
          const result = isYesNoHabit(habit) ? yesNoStatus(habit.direction, n, entry.amount !== null && !n, entry.amount === null) : null;
          return <li key={entry.id} className="py-3">
            <div className="flex justify-between gap-2 tabular-nums">
              <span className="text-muted">{formatDayMonth(entry.date, locale)} · {formatTime(entry.recordedAt, locale)}</span>
              <strong className="text-right font-medium wrap-anywhere">{result ? m.habitResult[result] : entry.amount === null ? m.habitReview.confirmed : !n ? m.habitEntry.skipped : habit.measure === "check" ? m.habitManager.times(n) : n.toLocaleString(locale) + " " + unit}</strong>
            </div>
            {entry.note && <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{entry.note}</p>}
          </li>;
        })}
      </ul>
    </dialog>
  </>;
}
