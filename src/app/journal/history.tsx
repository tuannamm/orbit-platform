import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ImageIcon, Star } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { formatCalendarDayHeading, formatMonthLabel } from "@/lib/i18n/format";
import { buildMonthGrid, shiftMonthKey } from "@/lib/ui-dates";
import type { listJournal } from "@/lib/journal";

export const moods = ["😞", "🙁", "😐", "🙂", "😄"];
type Results = Awaited<ReturnType<typeof listJournal>>;

export function History({ userId, today, day, month, setMonth, query, favorites, open, busy, clearSamples }: {
  userId: string; today: string; day: string; month?: string; setMonth: (month: string) => void;
  clearSamples: () => void; query: string; favorites: boolean; open: (day: string) => void; busy: boolean;
}) {
  const { journal: m, dates, datePicker, AppError } = useMessages();
  const locale = useLocale();
  const [results, setResults] = useState<Results>({ rows: [], more: false });
  const [state, setState] = useState<"loading" | "error" | "done">("loading");
  const [page, setPage] = useState<{ before?: string }>({});

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/journal/list", {
          method: "POST", headers: { "Content-Type": "application/json", "X-Orbit-Journal": userId },
          signal: controller.signal, body: JSON.stringify({ query, favorites, month, ...page }),
        });
        if (!res.ok) throw Error();
        const data: Results = await res.json();
        if (controller.signal.aborted) return;
        setResults(old => page.before ? { rows: [...old.rows, ...data.rows], more: data.more } : data);
        setState("done");
      } catch {
        if (!controller.signal.aborted) setState("error");
      }
    }, query && !page.before ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [userId, month, query, favorites, page]);

  const rows = results.rows;
  return <>
    {!month && rows.some(row => row.sample) && <button className="min-h-11 self-end text-xs text-muted underline" disabled={busy} onClick={clearSamples}>{m.clearSamples}</button>}
    {month ? <>
      <div className="flex items-center justify-between">
        <button className="grid size-11 place-items-center" aria-label={datePicker.previousMonth} disabled={month === "0100-01"} onClick={() => setMonth(shiftMonthKey(month, -1))}><ChevronLeft size={20}/></button>
        <button className="min-h-11 font-semibold" onClick={() => setMonth(today.slice(0,7))}>{formatMonthLabel(month, locale)}</button>
        <button className="grid size-11 place-items-center" aria-label={datePicker.nextMonth} disabled={month === "9999-12"} onClick={() => setMonth(shiftMonthKey(month, 1))}><ChevronRight size={20}/></button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
        {dates.pickerWeekdays.map(label => <span key={label} className="py-2 text-xs text-muted">{label}</span>)}
        {buildMonthGrid(month, today).map(cell => {
          if (!cell.inMonth) return <span key={cell.iso}/>;
          const row = rows.find(r => r.day === cell.iso);
          return <button key={cell.iso} disabled={busy} onClick={() => open(cell.iso)}
            aria-current={cell.isToday ? "date" : undefined}
            aria-label={[formatCalendarDayHeading(cell.iso, today, locale), row && m.hasEntry, row?.favorite && m.favorites].filter(Boolean).join(", ")}
            className={"flex h-14 flex-col items-center justify-center rounded-xl hover:bg-surface " +
              (cell.iso === day ? "bg-cat-blue-soft text-accent" : cell.isToday ? "text-accent font-bold" : "")}>
            {cell.day}
            <span className="flex h-5 items-center gap-0.5 text-xs">
              {row?.mood ? moods[row.mood - 1] : row && <span className="size-1.5 rounded-full bg-accent"/>}
              {row?.favorite && <Star size={10} className="fill-current text-cat-orange"/>}
            </span>
          </button>;
        })}
      </div>
      <button className="min-h-11 w-full text-sm text-accent" disabled={busy} onClick={() => open(today)}>{datePicker.today}</button>
    </> : <ul className="divide-y divide-line">
      {rows.map(row => <li key={row.day}>
        <button disabled={busy} className="block w-full py-4 text-left" onClick={() => open(row.day)}>
          <span className="flex items-center gap-2 text-sm font-semibold">
            {row.mood && <span className="text-xl">{moods[row.mood - 1]}</span>}
            <time className="mr-auto" dateTime={row.day}>{formatCalendarDayHeading(row.day, today, locale)}</time>
            {row.sample && <span className="rounded bg-surface-2 px-1.5 py-1 text-xs font-normal text-muted">{m.sample}</span>}
            {row.photoCount > 0 && <span className="flex items-center gap-1 text-xs text-muted"><ImageIcon size={14} aria-label={m.photo}/>{row.photoCount}</span>}
            {row.favorite && <Star size={16} aria-label={m.favorites} className="fill-current text-cat-orange"/>}
          </span>
          {row.preview && <span className="mt-1 line-clamp-2 text-sm leading-6 text-muted [overflow-wrap:anywhere]">{row.preview}</span>}
        </button>
      </li>)}
    </ul>}
    {state === "loading" ? <p role="status" className="text-center text-sm text-muted">{m.loading}</p>
      : state === "error" || results.more ? <button className="min-h-11 w-full text-accent" onClick={() => {
        setState("loading");
        setPage({ before: rows.at(-1)?.day });
      }}>{state === "error" ? AppError.retry : m.more}</button>
      : !month && !rows.length && <EmptyState label={m.empty}/>}
  </>;
}
