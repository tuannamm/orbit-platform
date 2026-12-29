"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, LoaderCircle, Minus, Pencil, Plus, Trash2, X } from "lucide-react";
import { saveHabitEntry } from "@/app/habits/actions";
import type { getHabits } from "@/lib/habits";
import type { getHabitEntries } from "@/lib/habit-entries";
import { formatShortTaskDate, formatTime } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";

type Props = {
  habit: Awaited<ReturnType<typeof getHabits>>["habits"][number];
  entries: Awaited<ReturnType<typeof getHabitEntries>>;
  date: string;
  today: string;
};

export function HabitCell({ habit, entries, date, today }: Props) {
  const { habitEntry: m, habitManager: labels, habitForm } = useMessages();
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const pressed = useRef(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const step = Number(habit.step);
  const [draft, setValue] = useState<string | null>(null);
  const value = draft ?? String(step);
  const amount = Number(value.replace(",", "."));
  const check = habit.measure === "check";
  const quick = check && !entries.length;
  const total = entries.reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 1000), 0) / 1000;
  const skipped = entries.length > 0 && total === 0;
  const single = check && habit.period === "day" && habit.direction === "build" && Number(habit.target) === 1;
  const unit = habit.measure === "duration" ? labels.minutes : habit.unit;
  const day = formatShortTaskDate(date, today, locale);
  const number = (n: number) => n.toLocaleString(locale, { useGrouping: false });
  const description = (n: number) => check ? labels.times(n) : number(n) + " " + unit;
  const title = [habit.name, day, skipped ? m.skipped : total ? description(total) : date <= today ? m.add : ""].filter(Boolean).join(" · ");

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function save(action: "add" | "edit" | "delete" | "skip", id = "") {
    if (pending || date > today) return;
    setError("");
    const form = new FormData();
    form.set("date", date);
    form.set("habitId", habit.id);
    form.set("action", action);
    if (id) form.set("id", id);
    if (action === "add" || action === "edit") {
      if (!/^\d{1,11}([.,]\d{1,3})?$/.test(value) || !(amount > 0)) {
        setError(m.invalid);
        return;
      }
      form.set("amount", String(amount));
    }
    start(async () => {
      try {
        const result = await saveHabitEntry(form);
        if (result.ok) {
          dialog.current?.close();
          return;
        }
        setError(result.error === "missing" ? labels.missing : labels.failed);
      } catch {
        setError(labels.failed);
      }
      setOpen(true);
    });
  }

  return <>
    <button type="button" disabled={pending || date > today} aria-busy={pending}
      aria-label={title} title={quick ? m.options : title}
      className={`mx-auto grid h-10 w-full max-w-10 shrink-0 cursor-pointer select-none place-items-center rounded-xl border text-xs font-medium tabular-nums [-webkit-touch-callout:none] disabled:cursor-default disabled:opacity-40 ${
        total ? "border-transparent bg-[var(--cat-violet-soft)] text-accent" : "border-line bg-bg text-muted"
      }`}
      onPointerDown={() => { pressed.current = performance.now(); }}
      onContextMenu={event => { event.preventDefault(); if (!pending && date <= today) setOpen(true); }}
      onClick={event => {
        if (open) return;
        if (quick && event.detail > 0 && performance.now() - pressed.current < 450) save("add");
        else setOpen(true);
      }}>
      {pending ? <LoaderCircle size={16} className="animate-spin" /> : skipped ? <Minus size={16} />
        : !total ? date <= today && <Plus size={14} /> : single ? <Check size={18} />
        : <span className="max-w-full truncate">{number(total).length > 5 ? total.toLocaleString(locale, { notation: "compact", maximumSignificantDigits: 2 }) : number(total)}</span>}
    </button>
    {open && <dialog ref={dialog} aria-label={title}
      className="m-auto max-h-[85dvh] w-[min(90vw,26rem)] space-y-3 overflow-y-auto rounded-2xl border border-line bg-bg p-4 text-left text-ink backdrop:bg-black/50"
      onCancel={event => { if (pending) event.preventDefault(); }}
      onClose={() => { setOpen(false); setEditing(""); setValue(null); setError(""); }}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 wrap-anywhere">
          <h2 className="font-semibold">{habit.name}</h2>
          <p className="text-sm text-muted">{day}{total ? " · " + description(total) : ""}</p>
        </div>
        <button type="button" className="row-toggle shrink-0" disabled={pending} aria-label={labels.close}
          onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>
      {!skipped && !(single && total) && <form onSubmit={event => {
        event.preventDefault();
        save(editing ? "edit" : "add", editing);
      }}>
        <fieldset disabled={pending} className="min-w-0 space-y-3">
          {!check && <div className="flex items-start gap-2">
            <button type="button" className="button w-11 shrink-0" aria-label={"−" + description(step)} disabled={!(amount > step)}
              onClick={() => setValue(String(Number((amount - step).toFixed(3))))}><Minus size={18} /></button>
            <label className="min-w-0 flex-1 text-center text-sm text-muted wrap-anywhere">
              <span className="sr-only">{habitForm[habit.measure]}</span>
              <input inputMode="decimal" className="field w-full text-center text-ink" required maxLength={15}
                value={value} onChange={event => setValue(event.target.value)} />
              {unit}
            </label>
            <button type="button" className="button w-11 shrink-0" aria-label={"+" + description(step)}
              onClick={() => setValue(String(Number(((amount || 0) + step).toFixed(3))))}><Plus size={18} /></button>
          </div>}
          <div className="flex gap-2">
            {!entries.length && <button type="button" className="button px-4" onClick={() => save("skip")}>{m.skip}</button>}
            {editing && <button type="button" className="button px-4" onClick={() => {
              setEditing(""); setValue(null); setError("");
            }}>{labels.cancel}</button>}
            <button type="submit" className="button button-primary flex-1">{editing ? labels.save : m.add}</button>
          </div>
        </fieldset>
      </form>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!!entries.length && <section>
        <h3 className="text-sm font-semibold text-muted">{m.history}</h3>
        <ul className="divide-y divide-line">
          {entries.map(entry => {
            const time = formatTime(entry.recordedAt, locale);
            return <li key={entry.id} className="flex items-center gap-2 text-sm">
              <time className="text-muted tabular-nums">{time}</time>
              <span className="flex-1 wrap-anywhere">{skipped ? m.skipped : description(Number(entry.amount))}</span>
              {!check && !skipped && <button type="button" className="row-toggle" aria-label={m.edit + " " + time}
                disabled={pending} onClick={() => {
                  setEditing(entry.id); setValue(String(Number(entry.amount))); setError("");
                  dialog.current?.querySelector("input")?.focus();
                }}><Pencil size={16} /></button>}
              <button type="button" className="row-toggle text-danger" aria-label={labels.remove + " " + time}
                disabled={pending} onClick={() => save("delete", entry.id)}><Trash2 size={16} /></button>
            </li>;
          })}
        </ul>
      </section>}
    </dialog>}
  </>;
}
