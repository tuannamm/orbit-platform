import { moveTrackingStart } from "@/lib/task-delays";
import { EmptyState } from "@/components/empty-state";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDaysIso, parseIsoDate } from "@/lib/ui-dates";
import { clock } from "@/lib/course";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { ProjectLabel } from "./project-label";
import { ChecklistMark } from "./checklist";
import { TaskFilesMark } from "./task-files";
import Link from "next/link";
import type { Category } from "@/lib/categories";
import { topCategories, type Overview } from "@/lib/overview";
import { formatCompactDate, formatDuration, formatHours, formatScheduledDuration, formatDateCompact, formatTime } from "@/lib/i18n/format";
import { OverviewAddEvent } from "./overview-add-event";

const dayHref = (date: string) => `/plan?date=${date}`;
const linkClass = "inline-flex min-h-11 items-center rounded text-sm font-medium text-accent hover:underline";
const surface = "rounded-xl border border-line bg-surface";

export async function OverviewView({ data, categories }: { data: Overview; categories: Category[] }) {
  const m = await getMessages();
  const locale = await getLocale();
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const dayLabel = (date: string) => formatCompactDate(date, locale, data.today);
  const { attention, week } = data;
  const categoryRows = topCategories(week.minutesByCategory).map((row) => {
    const category = categories.find((category) => category.id === row.categoryId);
    const name = row.categoryId === "other" ? m.overviewView.other : category?.name ?? m.overviewView.uncategorized;
    return { ...row, name, color: category?.color ?? "slate" };
  });
  const categoryMax = Math.max(1, ...categoryRows.map((row) => row.totalMinutes));
  const loadMax = Math.max(4, ...data.load.map(day => Math.ceil(day.minutes / 120))) * 120;
  const hasLoad = data.load.some(day => day.taskCount > 0 || day.minutes > 0);
  const attentionCount = attention.overdueCount + attention.oldInboxCount + attention.quietProjects.length;
  const hasAttention = attentionCount > 0;
  const isEmpty = !data.projects.length && !data.courses.length && !data.next && !data.openToday && !data.doneToday && !data.overlapsToday && !data.upcoming.length && !hasLoad && !week.totalTasks && !categoryRows.length && !hasAttention;
  const calendarHref = `/calendar?view=week&date=${data.today}`;
  const current = week.from <= data.today && week.to >= data.today;
  const weekRatio = week.totalTasks ? week.doneTasks / week.totalTasks : 0;
  const tracked = week.to >= moveTrackingStart || week.occurrences > 0;
  const rate = tracked && week.base ? week.delayed / week.base : null;
  const weekHref = `/calendar?view=week&date=${week.from}`;

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6 [&_a]:scroll-my-24 [&_button]:scroll-my-24">
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{m.overviewView.title}</h1>
        <p className="shrink-0 whitespace-nowrap text-sm text-muted">{dayLabel(data.today)}</p>
      </header>
      <section aria-labelledby="overview-week" className={`${surface} px-4 py-3`}>
        <div className="flex min-h-11 items-center justify-between gap-2">
          <h2 id="overview-week" className="text-base font-semibold">{m.overviewView.weekly}</h2>
          {!current && <Link href="/overview" scroll={false} className={linkClass}>{m.overviewView.thisWeek}</Link>}
        </div>
        <div className="-mx-3 flex items-center justify-between text-sm">
          <Link href={`/overview?week=${addDaysIso(week.from, -7)}`} scroll={false} aria-label={m.overviewView.previousWeek} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2"><ChevronLeft size={20}/></Link>
          <Link href={weekHref} className={linkClass}>{formatDateCompact(week.from, data.today, locale)} – {formatDateCompact(week.to, data.today, locale)}</Link>
          <Link href={`/overview?week=${addDaysIso(week.from, 7)}`} scroll={false} aria-label={m.overviewView.nextWeek} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-surface-2"><ChevronRight size={20}/></Link>
        </div>
        <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
          <span><strong className="text-xl">{week.doneTasks}/{week.totalTasks}</strong> {m.overviewView.tasksCompleted}</span>
          <span className="font-semibold text-accent">{week.totalTasks ? percent.format(weekRatio) : "—"}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-accent" style={{ width: `${weekRatio * 100}%` }} />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted">
          {(["carried", "forwarded", "delayed", "occurrences"] as const).map(key => (
            <div key={key} className="flex items-center justify-between gap-1">
              <dt>{m.overviewView[key]}</dt>
              <dd className="text-base font-semibold text-ink tabular-nums">{tracked || week[key] ? week[key] : "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 flex justify-between text-sm">
          <span>{m.overviewView.delayRate} {rate !== null && <span className="ml-1 text-xs text-muted tabular-nums">{week.delayed}/{week.base}</span>}</span>
          <span className="font-semibold text-warn-ink">{rate === null ? "—" : percent.format(rate)}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-orange-400" style={{ width: `${(rate ?? 0) * 100}%` }} />
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          <span>{m.overviewView.stillOverdue} · {week.overdue.length}</span>
          <Link className={linkClass} href={`/overview?week=${week.from}&view=delays`}>{m.overviewView.delayDetails}<ChevronRight size={16}/></Link>
        </div>
        {week.from <= moveTrackingStart && <p className="mt-1 text-xs text-muted">
          {m.overviewView.moveTracking(formatDateCompact(moveTrackingStart, data.today, locale))}
        </p>}
        {categoryRows.length > 0 && <details className="mt-3 border-t border-line">
          <summary className="cursor-pointer pt-3 text-sm font-semibold">{m.overviewView.timeByCategory}</summary>
          <p className="mt-1 text-xs leading-relaxed text-muted">{m.overviewView.estimatedTimeHint}</p>
          <ul className="mt-3 space-y-1">
            {categoryRows.map((row) => <li key={row.categoryId ?? "uncategorized"}>
              <Link href={weekHref} aria-label={m.overviewView.categoryTime(row.name, formatScheduledDuration(row.doneMinutes, locale, "long"), formatScheduledDuration(row.totalMinutes, locale, "long"))} className="block rounded py-2 hover:bg-surface-2 active:bg-surface-2">
                <span className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 line-clamp-2 wrap-anywhere">{row.name}</span><span className="shrink-0 whitespace-nowrap tabular-nums">{formatScheduledDuration(row.doneMinutes, locale)} <span className="text-muted">/ {formatScheduledDuration(row.totalMinutes, locale)}</span></span></span>
                <span aria-hidden="true" className="mt-2 block h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full overflow-hidden rounded-full" style={{ backgroundColor: `color-mix(in srgb, var(--cat-${row.color}) 40%, transparent)`, width: `${row.totalMinutes / categoryMax * 100}%` }}><span className="block h-full" style={{ backgroundColor: `var(--cat-${row.color})`, width: `${row.doneMinutes / row.totalMinutes * 100}%` }} /></span></span>
              </Link>
            </li>)}
          </ul>
        </details>}
      </section>
      {isEmpty ? (
        <section className={`${surface} p-4 sm:p-5`} aria-labelledby="overview-welcome">
          <h2 id="overview-welcome" className="sr-only">{m.overviewView.emptyTitle}</h2>
          <EmptyState label={m.overviewView.emptyHint} />
          <div className="flex flex-wrap items-start justify-center gap-2">
            <OverviewAddEvent today={data.today} />
            <Link href="/inbox" className="button">{m.overviewView.openInbox}</Link>
          </div>
        </section>
      ) : (
        <>
          <section className={`${surface} p-4`} aria-labelledby="overview-next">
            <h2 id="overview-next" className="text-sm font-medium text-muted">{m.overviewView.nextToday}</h2>
            {data.next ? (
              <Link href={dayHref(data.today)} className="mt-2 block rounded hover:bg-surface-2 active:bg-surface-2">
                <p className="flex flex-wrap items-baseline gap-x-2 text-accent">
                  <span className="text-3xl font-semibold tabular-nums">{formatTime((data.next.until === "leave" ? data.next.leaveTime : data.next.startTime)!, locale)}</span>
                  <span className="text-sm font-medium">{data.next.until === "leave" ? m.overviewView.leave : m.overviewView.start}</span>
                </p>
                <p className="mt-1 line-clamp-2 text-base font-semibold wrap-anywhere">{data.next.title}</p>
                <ProjectLabel projectId={data.next.projectId} name={data.next.projectName} />
                {data.next.until === "leave" && <p className="mt-1 text-sm text-muted">{m.common.appointmentTravel(formatTime(data.next.startTime, locale), formatDuration(data.next.travelMinutes, locale))}</p>}
              </Link>
            ) : <EmptyState compact label={m.overviewView.noUpcoming} />}
            {(data.openToday > 0 || data.doneToday > 0 || data.overlapsToday > 0) && <div className="mt-2 flex flex-wrap gap-x-4">
              {data.openToday > 0 && <Link className={linkClass} href={dayHref(data.today)}>{m.common.tasksLeft(data.openToday)}</Link>}
              {data.doneToday > 0 && <Link className={linkClass} href={`${dayHref(data.today)}&tab=done`}>{m.overviewView.doneToday(data.doneToday)}</Link>}
              {data.overlapsToday > 0 && <Link className={`${linkClass} text-warn-ink`} href={dayHref(data.today)}>{m.common.overlaps(data.overlapsToday)}</Link>}
            </div>}
          </section>

          <section aria-labelledby="overview-load">
            <div className="bloc-heading-row"><h2 id="overview-load" className="bloc-heading">{m.overviewView.nextSevenDays}</h2></div>
            {hasLoad ? <div className={`${surface} p-2 text-xs tabular-nums sm:p-4`}>
              <div className="mb-2 flex items-center justify-between px-1 text-muted">
                <span>{m.overviewView.taskCount}</span>
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-orange-500" />≥ {formatHours(480, locale)}</span>
              </div>
              <div className="relative pl-8">
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-8 flex h-28 flex-col justify-between">
                  {[loadMax, loadMax / 2, 0].map(minutes => <div key={minutes} className="flex h-0 items-center text-muted">
                    <span className="w-8">{formatHours(minutes, locale, "compact")}</span>
                    <span className="flex-1 border-t border-line" />
                  </div>)}
                </div>
                <ul className="grid grid-cols-7">
                  {data.load.map(day => {
                    const today = day.date === data.today;
                    const busy = day.minutes >= 480;
                    const id = `load-${day.date}`;
                    const duration = formatDuration(day.minutes, locale);
                    const videoTime = day.videoSeconds ? clock(day.videoSeconds) : "—";
                    return <li key={day.date} className="min-w-0">
                      <button type="button" popoverTarget={id} aria-current={today ? "date" : undefined}
                        aria-label={`${dayLabel(day.date)}, ${m.overviewView.taskCount} ${day.taskCount}, ${m.overviewView.total} ${duration}, ${m.projects.videoTime} ${videoTime}`}
                        className="relative flex w-full cursor-pointer flex-col items-center rounded-lg pb-2 hover:bg-accent/10 aria-[current=date]:bg-accent/10 aria-[current=date]:text-accent">
                        <span className={`h-8 pt-1 font-semibold ${day.taskCount ? "" : "text-muted"}`}>{day.taskCount}</span>
                        <span className="flex h-28 w-full max-w-12 items-end px-1.5">
                          <span className={`w-full rounded-t-sm ${busy ? "bg-orange-500" : "bg-accent"}`} style={{ height: `${day.minutes / loadMax * 100}%` }} />
                        </span>
                        <span className="mt-2 font-semibold">{m.dates.weekdaysShort[parseIsoDate(day.date).dayOfWeek]}</span>
                        <span className="text-[10px] min-[390px]:text-xs">{formatDateCompact(day.date, day.date, locale)}</span>
                      </button>
                      <div id={id} popover="auto" className="load-popover w-52 rounded-xl border border-line bg-surface p-3 text-sm text-ink shadow-xl">
                        <Link href={dayHref(day.date)} className="mb-2 flex items-center justify-between font-semibold text-accent">
                          {dayLabel(day.date)} <span aria-hidden="true">→</span>
                        </Link>
                        <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-right tabular-nums [&>dt]:text-left [&>dt]:text-muted">
                          <dt>{m.overviewView.taskCount}</dt><dd>{day.taskCount}</dd>
                          <dt>{m.overviewView.total}</dt><dd className={busy ? "text-warn-ink" : ""}>{duration}</dd>
                          <dt>{m.projects.videoTime}</dt><dd>{videoTime}</dd>
                        </dl>
                      </div>
                    </li>;
                  })}
                </ul>
              </div>
            </div> : <EmptyState compact label={m.overviewView.noScheduledTime} />}
          </section>
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <div className="min-w-0 space-y-5">
            {(["projects", "courses"] as const).map(kind => data[kind].length > 0 && <section key={kind} aria-labelledby={`overview-${kind}`}>
              <div className="bloc-heading-row">
                <h2 id={`overview-${kind}`} className="bloc-heading">{m.overviewView[kind]}</h2>
                <span className="bloc-count">{data[kind].length}</span>
              </div>
              <ul className={`${surface} divide-y divide-line`}>
                {data[kind].map(entry => {
                  const { done, total } = entry;
                  const fraction = total ? done / total : 0;
                  const label = kind === "courses" ? m.overviewView.lessonsDone(done, total) : m.projects.progressLabel(done, total);
                  return <li key={entry.id}>
                    <Link href={`/projects/${entry.id}`} className="block space-y-2 rounded-xl px-4 py-3 hover:bg-surface-2 active:bg-surface-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="min-w-0 text-sm font-semibold wrap-anywhere">{entry.name}</h3>
                        {total > 0 && <span className="text-sm font-semibold text-accent tabular-nums">
                          {percent.format(fraction)}
                        </span>}
                      </div>
                      {total > 0 && <div role="progressbar" aria-label={entry.name} aria-valuetext={label}
                        aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}
                        className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${fraction * 100}%` }} />
                      </div>}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted tabular-nums min-[360px]:gap-x-3">
                        {entry.status !== "active" && <span className="font-medium">
                          {entry.status === "paused" ? m.projects.statusPaused : m.projects.statusDone}
                        </span>}
                        {total ? <>
                          <span>{label}</span>
                          {"totalSeconds" in entry && <span>{m.overviewView.courseTime(clock(entry.totalSeconds))}</span>}
                          {"remainingSeconds" in entry && entry.remainingSeconds > 0 && <span>{m.overviewView.timeLeft(clock(entry.remainingSeconds))}</span>}
                        </> : <span>{kind === "courses" ? m.overviewView.noLessons : m.projects.emptyProject}</span>}
                      </div>
                      {entry.nextTitle && entry.status === "active" && <p className="truncate text-sm">
                        <span className="text-muted">{m.projects.nextPrefix}</span> {entry.nextTitle}
                      </p>}
                    </Link>
                  </li>;
                })}
              </ul>
            </section>)}

          </div>
          <div className="min-w-0 space-y-5">
            {hasAttention ? <section aria-labelledby="overview-attention">
              <div className="bloc-heading-row"><h2 id="overview-attention" className="bloc-heading">{m.overviewView.needsAttention}</h2><span className="bloc-count">{attentionCount}</span></div>
              <div className={`${surface} divide-y divide-line`}>
                {([
                  { count: attention.overdueCount, tasks: attention.overdue, title: m.overviewView.overdue, all: m.common.allOverdue, href: "/review" },
                  { count: attention.oldInboxCount, tasks: attention.oldInbox, title: m.overviewView.oldInbox, all: m.common.allOldInbox, href: "/inbox" },
                ]).filter((group) => group.count > 0).map((group) => <div key={group.href} className="px-4 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-2"><h3 className="text-sm font-semibold">{group.title}</h3><Link href={group.href} aria-label={group.all(group.count)} className={linkClass}>{m.common.showAll(group.count)}</Link></div>
                  <ul>{group.tasks.slice(0, 3).map((task) => <li key={task.id}>
                    <Link href={group.href} className="flex min-h-11 flex-col items-start justify-center rounded py-1 text-sm hover:bg-surface-2 active:bg-surface-2">
                      <span className="line-clamp-2 wrap-anywhere">{task.title}</span>
                      {(task.projectName || (task.checklist?.length ?? 0) > 0 || (task.fileCount ?? 0) > 0) && (
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                          <ChecklistMark items={task.checklist} />
                          <TaskFilesMark count={task.fileCount} />
                          <ProjectLabel projectId={task.projectId} name={task.projectName} />
                        </span>
                      )}
                    </Link>
                  </li>)}</ul>
                </div>)}
                {attention.quietProjects.length > 0 && <div className="px-4 py-2">
                  <h3 className="py-2 text-sm font-semibold">{m.projectLinks.quietProjects}</h3>
                  <ul>{attention.quietProjects.map(project => <li key={project.id}><Link href={`/projects/${project.id}`} className="flex min-h-11 items-center rounded py-1 hover:bg-surface-2 active:bg-surface-2"><ProjectLabel projectId={project.id} name={project.name} /></Link></li>)}</ul>
                </div>}
              </div>
            </section> : <p className="sr-only">{m.projectLinks.noAttention}</p>}

            <section aria-labelledby="overview-upcoming">
              <div className="bloc-heading-row"><h2 id="overview-upcoming" className="bloc-heading">{m.overviewView.upcomingAppointments}</h2><Link href={calendarHref} className={linkClass}>{m.overviewView.viewCalendar}</Link></div>
              {data.upcoming.length ? <ul className={`${surface} divide-y divide-line`}>
                {data.upcoming.slice(0, 3).map((item) => <li key={`${item.id}-${item.date}`}>
                  <Link href={dayHref(item.date)} className="flex min-h-16 items-start gap-3 rounded-xl px-4 py-3 hover:bg-surface-2 active:bg-surface-2">
                    <span className="w-24 shrink-0 text-sm tabular-nums"><span className="block font-medium">{item.startTime && formatTime(item.startTime, locale)}</span><span className="text-muted">{dayLabel(item.date)}</span></span>
                    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-medium wrap-anywhere">{item.title}</span><span className="mt-1 block text-xs text-muted">{m.common.endsAt(item.endTime ? formatTime(item.endTime, locale) : "", item.endsNextDay)}</span></span>
                  </Link>
                </li>)}
              </ul> : <EmptyState compact label={m.overviewView.noAppointments} />}
            </section>
          </div>
        </div>
        </>
      )}
    </div>
  );
}
