"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, X } from "lucide-react";
import type { getHabits } from "@/lib/habits";
import type { getHabitEntries } from "@/lib/habit-entries";
import type { getHabitReviews } from "@/lib/habit-review";
import { useMessages, useLocale } from "@/lib/i18n/provider";
import { formatCompactDate } from "@/lib/i18n/format";
import { HabitInsights, type Insight } from "./habit-insights";
import { HabitHistory } from "./habit-history";
import { HabitForm } from "./habit-form";
import { HabitIcon } from "./habit-icon";

export function HabitDetail({ data, insight, selected, today, entries, reviews, close }: {
  data: Awaited<ReturnType<typeof getHabits>>; insight: Insight; selected: string; today: string;
  entries: Awaited<ReturnType<typeof getHabitEntries>>; reviews: Awaited<ReturnType<typeof getHabitReviews>>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const m = useMessages();
  const locale = useLocale();
  const h = insight.habit;
  const schedule = h.frequency === "interval" ? m.habitPeriod.interval(h.intervalDays)
    : h.frequency === "weekdays" ? h.days.map(day => m.dates.pickerWeekdays[day - 1]).join(", ")
    : h.frequency === "monthdays" ? m.habitForm.monthdays + " · " + h.days.join(", ") : m.habitForm.daily;
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-label={h.name} onClose={e => { if (e.target === e.currentTarget) close(); }}
    className="m-auto max-h-[92dvh] w-[min(96vw,32rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-3 pb-4 text-ink backdrop:bg-black/50">
    <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-line bg-bg py-2">
      <HabitIcon icon={h.icon} color={h.color}/>
      <h2 className="min-w-0 flex-1 pl-1 font-semibold wrap-anywhere">{h.name}</h2>
      <HabitHistory habit={h} entries={entries} reviews={reviews} selected={selected} today={today}/>
      <button type="button" className="row-toggle" aria-label={m.habitForm.edit} onClick={() => setEditing(true)}><Pencil size={17}/></button>
      <button type="button" className="row-toggle" aria-label={m.habitManager.close} onClick={() => dialog.current?.close()}><X size={18}/></button>
    </div>
    <div className="space-y-1 py-3 text-sm wrap-anywhere">
      <p>{[m.habits[h.direction], data.groups.find(g => g.id === h.groupId)?.name, data.categories.find(c => c.id === h.categoryId)?.name].filter(Boolean).join(" · ")}</p>
      <p className="text-muted">{schedule} · {m.habitForm.start} {formatCompactDate(h.startDate, locale)}</p>
      {h.notes && <p className="whitespace-pre-wrap">{h.notes}</p>}
    </div>
    <HabitInsights insights={[insight]} embedded />
    {editing && <HabitForm data={data} habit={h} close={() => setEditing(false)}/>}
  </dialog>;
}
