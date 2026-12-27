import { clock } from "@/lib/course";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { ProjectLabel } from "./project-label";
import { ChecklistMark } from "./checklist";
import { TaskFilesMark } from "./task-files";
import Link from "next/link";
import type { Category } from "@/lib/categories";
import { topCategories, type Overview } from "@/lib/overview";
import { parseIsoDate } from "@/lib/ui-dates";
import { formatCompactDate, formatDuration, formatScheduledDuration, formatDateCompact, formatTime } from "@/lib/i18n/format";
import { OverviewAddEvent } from "./overview-add-event";

const dayHref = (date: string) => `/?date=${date}`;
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
  const loadMax = Math.max(480, ...data.load.map((day) => day.minutes));
  const hasLoad = data.load.filter((day) => day.minutes > 0).length >= 2;
  const attentionCount = attention.overdueCount + attention.oldInboxCount + attention.quietProjects.length;
  const hasAttention = attentionCount > 0;
  const isEmpty = !data.projects.length && !data.courses.length && !data.next && !data.openToday && !data.doneToday && !data.overlapsToday && !data.upcoming.length && !data.load.some(day => day.items > 0) && !week.doneTasks && !categoryRows.length && !hasAttention;
  const calendarHref = `/calendar?view=week&date=${data.today}`;
  const weekHref = `/calendar?view=week&date=${week.from}`;

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6 [&_a]:scroll-my-24 [&_button]:scroll-my-24">
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">{m.overviewView.title}</h1>
        <p className="shrink-0 whitespace-nowrap text-sm text-muted">{dayLabel(data.today)}</p>
      </header>
      {isEmpty ? (
        <section className={`${surface} p-4 sm:p-5`} aria-labelledby="overview-welcome">
          <h2 id="overview-welcome" className="text-lg font-semibold">{m.overviewView.emptyTitle}</h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">{m.overviewView.emptyHint}</p>
          <div className="mt-4 flex flex-wrap items-start gap-2">
            <OverviewAddEvent today={data.today} />
            <Link href="/inbox" className="button">{m.overviewView.openInbox}</Link>
          </div>
        </section>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <div className="min-w-0 space-y-5">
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
              ) : <p className="mt-2 text-base">{m.overviewView.noUpcoming}</p>}
              {(data.openToday > 0 || data.doneToday > 0 || data.overlapsToday > 0) && <div className="mt-2 flex flex-wrap gap-x-4">
                {data.openToday > 0 && <Link className={linkClass} href={dayHref(data.today)}>{m.common.tasksLeft(data.openToday)}</Link>}
                {data.doneToday > 0 && <Link className={linkClass} href={`${dayHref(data.today)}&tab=done`}>{m.overviewView.doneToday(data.doneToday)}</Link>}
                {data.overlapsToday > 0 && <Link className={`${linkClass} text-warn-ink`} href={dayHref(data.today)}>{m.common.overlaps(data.overlapsToday)}</Link>}
              </div>}
            </section>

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
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted tabular-nums">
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
            </section> : <p className="text-sm text-muted">{m.projectLinks.noAttention}</p>}

            <section aria-labelledby="overview-upcoming">
              <div className="bloc-heading-row"><h2 id="overview-upcoming" className="bloc-heading">{m.overviewView.upcomingAppointments}</h2><Link href={calendarHref} className={linkClass}>{m.overviewView.viewCalendar}</Link></div>
              {data.upcoming.length ? <ul className={`${surface} divide-y divide-line`}>
                {data.upcoming.slice(0, 3).map((item) => <li key={`${item.id}-${item.date}`}>
                  <Link href={dayHref(item.date)} className="flex min-h-16 items-start gap-3 rounded-xl px-4 py-3 hover:bg-surface-2 active:bg-surface-2">
                    <span className="w-24 shrink-0 text-sm tabular-nums"><span className="block font-medium">{item.startTime && formatTime(item.startTime, locale)}</span><span className="text-muted">{dayLabel(item.date)}</span></span>
                    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-medium wrap-anywhere">{item.title}</span><span className="mt-1 block text-xs text-muted">{m.common.endsAt(item.endTime ? formatTime(item.endTime, locale) : "", item.endsNextDay)}</span></span>
                  </Link>
                </li>)}
              </ul> : <p className="text-sm text-muted">{m.overviewView.noAppointments}</p>}
            </section>
          </div>

          <div className="min-w-0 space-y-5">
            <section aria-labelledby="overview-load">
              <div className="bloc-heading-row"><h2 id="overview-load" className="bloc-heading">{m.overviewView.nextSevenDays}</h2></div>
              {hasLoad ? <div className={`${surface} p-3`}>
                <p id="overview-load-note" className="mb-3 text-xs leading-relaxed text-muted">{m.overviewView.scheduledTimeHint}</p>
                <ul className="grid grid-cols-7 gap-1" aria-describedby="overview-load-note">
                  {data.load.map((day) => <li key={day.date} className="min-w-0">
                    <Link href={dayHref(day.date)} aria-current={day.date === data.today ? "date" : undefined} aria-label={m.common.dayLoad(dayLabel(day.date), day.date === data.today, formatScheduledDuration(day.minutes, locale, "long"), day.items, day.minutes >= 480)} className={`flex h-full min-w-0 flex-col items-center rounded-lg px-0.5 py-2 text-center hover:bg-surface-2 active:bg-surface-2 ${day.date === data.today ? "bg-surface-2" : ""}`}>
                      <span className={`text-xs ${day.date === data.today ? "font-bold text-accent" : "text-muted"}`}>{m.dates.weekdaysShort[parseIsoDate(day.date).dayOfWeek]}</span>
                      <span className="mt-1 min-h-14 text-xs tabular-nums text-muted wrap-anywhere">{day.date === data.today ? m.overviewView.today : formatDateCompact(day.date, data.today, locale)}</span>
                      <span aria-hidden="true" className="mt-3 flex h-20 w-full max-w-6 items-end border-b border-line"><span className={`w-full rounded-t-sm ${day.minutes >= 480 ? "bg-warn-ink" : "bg-accent"}`} style={{ height: `${day.minutes / loadMax * 100}%` }} /></span>
                      <span className={`mt-2 text-xs font-medium tabular-nums wrap-anywhere ${day.minutes ? "" : "text-muted"}`}>{formatScheduledDuration(day.minutes, locale, "compact")}</span>
                      <span className={`mt-1 text-xs leading-tight wrap-anywhere ${day.minutes >= 480 ? "text-warn-ink" : "text-muted"}`}>{day.minutes >= 480 ? m.overviewView.veryBusy : "\u00a0"}</span>
                    </Link>
                  </li>)}
                </ul>
              </div> : <p className="text-sm text-muted">{data.load.some(day => day.minutes > 0) ? m.common.daysScheduled(data.load.filter(day => day.minutes > 0).length) : m.overviewView.noScheduledTime} <Link href={calendarHref} className="rounded text-accent underline">{m.overviewView.openCalendar}</Link></p>}
            </section>

            <section aria-labelledby="overview-week">
              <div className="bloc-heading-row flex-wrap"><h2 id="overview-week" className="bloc-heading">{m.overviewView.thisWeek}</h2><div className="flex flex-wrap items-center gap-x-3">{week.doneTasks > 0 && <Link href={weekHref} className={linkClass}>{m.common.tasksDone(week.doneTasks)}</Link>}<Link href={weekHref} className={linkClass}>{formatDateCompact(week.from, data.today, locale)}–{formatDateCompact(week.to, data.today, locale)}</Link></div></div>
              {categoryRows.length ? <div className={`${surface} p-4`}>
                <h3 className="text-sm font-semibold">{m.overviewView.timeByCategory}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">{m.overviewView.estimatedTimeHint}</p>
                <ul className="mt-3 space-y-1">
                  {categoryRows.map((row) => <li key={row.categoryId ?? "uncategorized"}>
                    <Link href={weekHref} aria-label={m.overviewView.categoryTime(row.name, formatScheduledDuration(row.doneMinutes, locale, "long"), formatScheduledDuration(row.totalMinutes, locale, "long"))} className="block rounded py-2 hover:bg-surface-2 active:bg-surface-2">
                      <span className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 line-clamp-2 wrap-anywhere">{row.name}</span><span className="shrink-0 whitespace-nowrap tabular-nums">{formatScheduledDuration(row.doneMinutes, locale)} <span className="text-muted">/ {formatScheduledDuration(row.totalMinutes, locale)}</span></span></span>
                      <span aria-hidden="true" className="mt-2 block h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full overflow-hidden rounded-full" style={{ backgroundColor: `color-mix(in srgb, var(--cat-${row.color}) 40%, transparent)`, width: `${row.totalMinutes / categoryMax * 100}%` }}><span className="block h-full" style={{ backgroundColor: `var(--cat-${row.color})`, width: `${row.doneMinutes / row.totalMinutes * 100}%` }} /></span></span>
                    </Link>
                  </li>)}
                </ul>
              </div> : <p className="text-sm text-muted">{m.overviewView.noEstimates}</p>}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
