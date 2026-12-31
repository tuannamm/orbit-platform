"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CheckCircle2, Moon, X } from "lucide-react";
import { saveHabitReview } from "@/app/habits/actions";
import type { getHabitEntries } from "@/lib/habit-entries";
import { addDaysIso } from "@/lib/ui-dates";
import type { getHabitReviews } from "@/lib/habit-review";
import { reviewRevision } from "@/lib/habit-review-state";
import { habitTotal, isHabitDue, isYesNoHabit, yesNoStatus } from "@/lib/habit-schedule";
import type { getHabits } from "@/lib/habits";
import { formatCalendarDayHeading, formatShortTaskDate } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { NOTES_MAX } from "@/lib/tasks";
import { EmptyState } from "./empty-state";
import { HabitCell } from "./habit-cell";
import { HabitIcon } from "./habit-icon";

export function HabitReview({ data, entries, today, reviews, historical }: {
  data: Awaited<ReturnType<typeof getHabits>>;
  entries: Awaited<ReturnType<typeof getHabitEntries>>;
  today: string;
  historical?: string;
  reviews: Awaited<ReturnType<typeof getHabitReviews>>;
}) {
  const { dayTabs, habitResult, habitReview: m, habitManager: labels, habitEntry } = useMessages();
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [selected, select] = useState(today);
  const review = reviews.find(r => r.date === selected);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const note = notes[selected] ?? "";
  const zeros = drafts[selected] ?? [];
  const setNote = (value: string) => setNotes({ ...notes, [selected]: value });
  const setZeros = (value: string[]) => setDrafts({ ...drafts, [selected]: value });
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  const groupOrder = new Map(data.groups.map((group, i) => [group.id, i]));
  const rank = (id: string | null) => id ? groupOrder.get(id) ?? data.groups.length : data.groups.length;
  const due = data.habits.filter(h => review ? review.habitIds.includes(h.id)
    : !h.pausedAt && !h.archivedAt && isHabitDue(h, selected)).sort((a, b) => rank(a.groupId) - rank(b.groupId));
  const day = entries.filter(e => e.date === selected);
  const blank = due.filter(h => !day.some(e => e.habitId === h.id));
  const zeroIds = (review?.zeroIds ?? zeros).filter(id => blank.some(h => h.id === id));
  // A new log supersedes a draft zero, even if the log is later removed.
  if (!review && zeroIds.length !== zeros.length) setZeros(zeroIds);
  const remaining = blank.length - zeroIds.length;
  const yesterday = addDaysIso(today, -1);
  const dates = historical ? [historical, yesterday, today] : [yesterday, today];
  const closed = reviews.some(r => r.date === today);
  const title = review ? m.closed : m.close;

  function submit() {
    if (pending || (!review && remaining)) return;
    setError("");
    const form = new FormData();
    form.set("date", selected);
    form.set("action", review ? "reopen" : "close");
    if (review) {
      form.set("closedAt", review.closedAt.toISOString());
      setNote(review.note);
      setZeros(review.zeroIds);
    } else {
      form.set("revision", reviewRevision(data.habits, entries, selected));
      form.set("note", note);
      for (const id of zeroIds) form.append("zeroId", id);
    }
    start(async () => {
      try {
        const result = await saveHabitReview(form);
        if (!result.ok) setError(result.error === "stale" ? m.changed : labels.failed);
        else if (!review) dialog.current?.close();
      } catch {
        setError(labels.failed);
      }
    });
  }

  return <>
    <button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-accent"
      aria-haspopup="dialog" onClick={() => { select(today); setError(""); setOpen(true); }}>
      {closed ? <CheckCircle2 size={17} /> : <Moon size={17} />}{closed ? m.closed : m.close}
    </button>
    {open && <dialog ref={dialog} onClose={event => { if (event.target === event.currentTarget) setOpen(false); }} aria-label={title} onCancel={e => { if (pending) e.preventDefault(); }}
      className="m-auto max-h-[90dvh] w-[min(94vw,30rem)] flex-col overflow-hidden rounded-2xl border border-line bg-bg text-ink open:flex backdrop:bg-black/50">
      <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-muted">{formatCalendarDayHeading(selected, today, locale)}</p>
        </div>
        <button type="button" aria-label={labels.close} className="row-toggle" disabled={pending}
          onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>
      <div className="mx-3 mt-3 flex shrink-0 rounded-xl bg-surface p-1">
        {dates.map(date => <button type="button" key={date} disabled={pending}
          aria-pressed={selected === date} onClick={() => { select(date); setError(""); }}
          className="min-h-10 flex-1 cursor-pointer rounded-lg text-sm text-muted aria-pressed:bg-surface-2 aria-pressed:font-semibold aria-pressed:text-accent">
          {date === today ? dayTabs.today : date === yesterday ? m.yesterday : formatShortTaskDate(date, today, locale)}
        </button>)}
      </div>
      <div key={selected} className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 sm:px-4" inert={pending}>
        {!due.length && <EmptyState label={m.empty} />}
        <ul className="divide-y divide-line">
          {due.map(h => {
            const logs = day.filter(e => e.habitId === h.id);
            const zero = zeroIds.includes(h.id);
            const total = habitTotal("day", selected, logs);
            const skipped = logs.length > 0 && !total;
            const missing = !logs.length && !zero;
            const limit = h.direction === "limit";
            const target = Number(h.target);
            const daily = h.period === "day";
            const progress = daily ? total : habitTotal(h.period, selected, entries.filter(e => e.habitId === h.id));
            const result = isYesNoHabit(h) ? yesNoStatus(h.direction, total, skipped, zero) : null;
            const confirmLabel = result ? habitResult.no : m.zero;
            const status = skipped ? habitEntry.skipped : missing ? m.missing : !daily ? ""
              : limit ? total > target ? m.exceeded : review ? m.within : ""
              : total >= target ? m.met : m.missed;
            const unit = h.measure === "duration" ? labels.minutes : h.unit;
            const goal = h.measure === "check" ? labels.times(target) : target.toLocaleString(locale) + " " + unit;
            return <li key={h.id} className="flex items-center gap-2 py-3">
              <span className="hidden min-[370px]:block"><HabitIcon icon={h.icon} color={h.color} /></span>
              <div className="min-w-0 flex-1 wrap-anywhere">
                <h3 className="text-sm font-medium">{h.name}</h3>
                <p className="mt-0.5 text-xs text-muted tabular-nums">
                  {result ? <span className={result === "met" ? "text-cat-teal" : result === "missed" ? "text-danger" : ""}>{habitResult[result]}</span> : <>
                  {status && <span className={status === m.exceeded ? "text-danger" : ""}>{status} · </span>}
                  {daily && (skipped || missing) ? "–" : progress.toLocaleString(locale)} / {limit && "≤ "}{goal}{!daily && "/" + labels[h.period]}
                  </>}
                </p>
              </div>
              {!review && !logs.length && <button type="button" aria-pressed={zero}
                aria-label={confirmLabel + " · " + h.name} onClick={() => setZeros(zero ? zeros.filter(id => id !== h.id) : [...zeros, h.id])}
                className="min-h-10 shrink-0 rounded-xl border border-line px-2 text-xs font-medium text-muted aria-pressed:border-accent aria-pressed:bg-cat-violet-soft aria-pressed:text-accent">
                {zero ? (result ? habitResult.confirmed : m.confirmed) : confirmLabel}
              </button>}
              {review && !daily && !skipped && <span className="text-sm tabular-nums">{total.toLocaleString(locale)}</span>}
              {!review && <HabitCell inReview habit={h} date={selected} today={today} entries={logs} />}
            </li>;
          })}
        </ul>
        {review ? review.note && <p className="rounded-xl bg-surface p-3 text-sm whitespace-pre-wrap wrap-anywhere">{review.note}</p>
          : !!due.length && <textarea className="field mt-2 w-full" rows={2} value={note} maxLength={NOTES_MAX}
            aria-label={m.note} placeholder={m.note} onChange={e => setNote(e.target.value)} />}
      </div>
      {selected !== historical && (review || !!due.length) && <div className="shrink-0 space-y-2 border-t border-line p-3">
        {review && <p className="text-xs text-muted">{m.reopenHint}</p>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="button" className={`button w-full ${review ? "" : "button-primary"}`}
          disabled={pending || (!review && remaining > 0)} onClick={submit}>
          {review ? m.reopen : m.close}
          {!review && <span className="font-normal tabular-nums">{due.length - remaining}/{due.length}</span>}
        </button>
      </div>}
    </dialog>}
  </>;
}
