"use client";

import { useMessages, useLocale } from "@/lib/i18n/provider";
import { buildMonthGrid } from "@/lib/ui-dates";
import { formatFullDateAria, formatCalendarDayHeading } from "@/lib/i18n/format";
import type { HabitRow } from "./habit-period-review";

export function HabitCalendar({ rows, selected, today, filter, choose, go }: {
  rows: HabitRow[]; selected: string; today: string; filter: string;
  choose: (id: string) => void; go: (date: string) => void;
}) {
  const m = useMessages();
  const t = m.habitPeriod;
  const locale = useLocale();
  const cells = buildMonthGrid(selected.slice(0,7), today);
  const days = rows.filter(r => !filter || r.habit.id === filter).flatMap(r => r.days);
  const colors = { met: "bg-accent", missed: "bg-danger", logged: "bg-cat-blue", skipped: "bg-muted", missing: "bg-line" };
  return <div className="space-y-3">
    <select className="field w-full" aria-label={t.all} value={filter} onChange={e => choose(e.target.value)}>
      <option value="">{t.all}</option>
      {rows.map(r => <option key={r.habit.id} value={r.habit.id}>{r.habit.name}</option>)}
    </select>
    <div className="grid grid-cols-7 gap-y-1 text-center">
      {m.dates.pickerWeekdays.map(d => <span key={d} className="text-xs text-muted">{d}</span>)}
      {cells.map(({ iso, day, inMonth, isToday }, index) => {
        if (!inMonth) return index < 7 ? <span key={iso}/> : null;
        const results = days.filter(d => d.date === iso);
        const logged = results.filter(d => d.amount !== null).length;
        const state = results[0]?.status;
        const info = filter && state ? (state === "met" || state === "missed" ? m.habitReview[state] : t[state])
          : results.length ? t.logged + " " + logged + "/" + results.length : "";
        return <button key={iso} type="button" onClick={() => go(iso)} aria-current={isToday ? "date" : undefined}
          aria-label={[formatFullDateAria(iso,today,undefined,false,locale),info].filter(Boolean).join(" · ")} aria-pressed={selected === iso}
          className="flex min-h-12 flex-col items-center justify-center rounded-xl text-sm tabular-nums aria-pressed:bg-cat-violet-soft aria-pressed:text-accent aria-[current=date]:font-bold">
          <time dateTime={iso}>{day}</time>
          <span className="mt-1 flex h-3 items-center gap-1 text-[10px] text-muted">
            {filter ? results.map(d => <span key={d.date} className={`size-2 rounded-full ${colors[d.status]}`}/>) :
              !!results.length && <span className={logged === results.length ? "text-accent" : ""}>{logged}/{results.length}</span>}
          </span>
        </button>;
      })}
    </div>
    {filter && <div className="flex flex-wrap justify-center gap-2 text-xs text-muted">
      {(Object.keys(colors) as (keyof typeof colors)[]).map(key => <span key={key} className="flex items-center gap-1">
        <span className={`size-2 rounded-full ${colors[key]}`}/>{key === "met" || key === "missed" ? m.habitReview[key] : t[key]}
      </span>)}
    </div>}
    <h3 className="border-t border-line pt-3 text-sm font-semibold">{formatCalendarDayHeading(selected,today,locale)}</h3>
  </div>;
}
