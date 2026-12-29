import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { formatDateCompact } from "@/lib/i18n/format";
import { addDaysIso, parseIsoDate } from "@/lib/ui-dates";
import type { Overview } from "@/lib/overview";
import { moveTrackingStart } from "@/lib/task-delays";
import { EmptyState } from "./empty-state";

export async function DelayDetails({ week, today }: { week: Overview["week"]; today: string }) {
  const { overviewView: m, dates } = await getMessages();
  const locale = await getLocale();
  const date = (iso: string) => formatDateCompact(iso, today, locale);
  const tracked = week.to >= moveTrackingStart || week.occurrences > 0;
  const previous = addDaysIso(week.from, -7);
  const previousTracked = previous >= moveTrackingStart || week.previous.occurrences > 0;
  const max = Math.max(1, ...week.days.map(day => day.count));
  const rate = tracked && week.base ? new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 })
    .format(week.delayed / week.base) : "—";
  const card = "rounded-xl border border-line bg-surface p-4";
  const arrow = "grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2";
  return (
    <div className="mx-auto max-w-xl space-y-4 pb-6 text-sm">
      <Link href={`/overview?week=${week.from}`} className="inline-flex min-h-11 items-center gap-1 text-accent">
        <ChevronLeft size={18}/>{m.title}
      </Link>
      <h1 className="text-xl font-semibold">{m.delayTitle}</h1>
      <div className="flex items-center justify-between">
        <Link className={arrow} aria-label={m.previousWeek} href={`/overview?week=${previous}&view=delays`}><ChevronLeft size={20}/></Link>
        <span className="font-semibold">{date(week.from)} – {date(week.to)}</span>
        <Link className={arrow} aria-label={m.nextWeek} href={`/overview?week=${addDaysIso(week.from, 7)}&view=delays`}><ChevronRight size={20}/></Link>
      </div>
      <section className={card}>
        <h2 className="flex justify-between font-semibold">
          {m.delayRate}
          <span className="tabular-nums">{tracked && <span className="mr-2 font-normal text-muted">{week.delayed}/{week.base}</span>}{rate}</span>
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted">{m.delayRule}</p>
        {week.from <= moveTrackingStart && <p className="mt-2 text-xs text-muted">{m.moveTracking(date(moveTrackingStart))}</p>}
        <table className="mt-4 w-full text-right text-xs tabular-nums">
          <thead className="text-muted"><tr><th/><th scope="col">{m.taskCount}</th><th scope="col">{m.occurrences}</th></tr></thead>
          <tbody>
            <tr><th className="py-2 text-left" scope="row">{m.selectedWeek}</th><td>{tracked ? week.delayed : "—"}</td><td>{tracked ? week.occurrences : "—"}</td></tr>
            <tr className="text-muted"><th className="text-left" scope="row">{m.compareWeek}</th><td>{previousTracked ? week.previous.delayed : "—"}</td><td>{previousTracked ? week.previous.occurrences : "—"}</td></tr>
          </tbody>
        </table>
        {previous < moveTrackingStart && <p className="mt-2 text-xs text-muted">{m.incomplete}</p>}
      </section>
      <section className={card}>
        <h2 className="font-semibold">{m.byPlanned}</h2>
        <ul className="mt-3 grid grid-cols-7 text-center text-xs tabular-nums">
          {week.days.map(day => <li key={day.date}>
            <span>{!day.count && (day.date < moveTrackingStart || day.date > today) ? "—" : day.count}</span>
            <span className="my-1 flex h-24 items-end justify-center border-b border-line">
              <span className="w-1/2 max-w-7 rounded-t bg-orange-400" style={{ height: `${day.count / max * 100}%` }}/>
            </span>
            <time dateTime={day.date}>{dates.weekdaysShort[parseIsoDate(day.date).dayOfWeek]}<span className="block text-muted">{day.date.slice(-2)}</span></time>
          </li>)}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{m.ranked}</h2>
        {week.ranked.length ? <div className="divide-y divide-line rounded-xl border border-line bg-surface px-3">
          {week.ranked.map(task => <details key={task.id}>
            <summary className="cursor-pointer py-3 wrap-anywhere">
              <span className="float-right ml-3 font-semibold text-warn-ink">{m.moveCount(task.history.length)}</span>{task.title}
            </summary>
            <ol className="space-y-2 pb-3 text-xs tabular-nums">
              {task.history.map(move => <li key={move.fromDate + move.toDate} className="flex flex-wrap justify-between gap-2">
                <span>{date(move.fromDate)} → {date(move.toDate)}</span>
                <span className="text-muted">{m.movedOn} {date(move.movedOn)}</span>
              </li>)}
            </ol>
          </details>)}
        </div> : <EmptyState label={m.noDelays} compact/>}
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{m.stillOverdue} · {week.overdue.length}</h2>
        <ul className="divide-y divide-line">{week.overdue.map(task => {
          const day = task.plannedDate ?? task.dueDate!;
          return <li key={task.id}><Link className="flex min-h-11 items-center justify-between gap-3 py-2" href={`/plan?date=${day}`}>
            <span className="wrap-anywhere">{task.title}</span><span className="shrink-0 text-muted">{date(day)}</span>
          </Link></li>;
        })}</ul>
      </section>
    </div>
  );
}
