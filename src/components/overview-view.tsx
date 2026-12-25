import Link from "next/link";
import type { Category } from "@/lib/categories";
import type { Overview } from "@/lib/overview";
import { formatDayMonth, formatDurationVi, parseIsoDate, WEEKDAYS_SHORT_VI } from "@/lib/ui-dates";
import { OverviewAddEvent } from "./overview-add-event";

const dayHref = (date: string) => `/?date=${date}`;
const dayLabel = (date: string) => `${WEEKDAYS_SHORT_VI[parseIsoDate(date).dayOfWeek]}, ${formatDayMonth(date)}`;
const linkClass = "inline-flex min-h-11 items-center rounded text-sm font-medium text-accent hover:underline";
const surface = "rounded-xl border border-line bg-surface";
const hours = (minutes: number) => minutes < 60 ? `${minutes}p` : `${Math.floor(minutes / 60)}h${minutes % 60 || ""}`;

export function OverviewView({ data, categories }: { data: Overview; categories: Category[] }) {
  const { attention, week } = data;
  const rows = week.minutesByCategory.filter((row) => row.minutes > 0).map((row) => {
    const category = categories.find((category) => category.id === row.categoryId);
    return { ...row, name: category?.name ?? "Chưa phân loại", color: category?.color ?? "slate" };
  }).sort((a, b) => b.minutes - a.minutes);
  const categoryRows = rows.slice(0, 5);
  if (rows.length > 5) categoryRows.push({ categoryId: "other", name: "Khác", color: "slate", minutes: rows.slice(5).reduce((total, row) => total + row.minutes, 0) });
  const categoryMax = Math.max(1, ...categoryRows.map((row) => row.minutes));
  const loadMax = Math.max(480, ...data.load.map((day) => day.minutes));
  const hasLoad = data.load.filter((day) => day.minutes > 0).length >= 2;
  const hasAttention = attention.overdueCount > 0 || attention.oldInboxCount > 0;
  const isEmpty = !data.next && !data.openToday && !data.doneToday && !data.overlapsToday && !data.upcoming.length && !data.load.some(day => day.items > 0) && !week.doneTasks && !categoryRows.length && !hasAttention;
  const calendarHref = `/calendar?view=week&date=${data.today}`;
  const weekHref = `/calendar?view=week&date=${week.from}`;

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6 [&_a]:scroll-my-24 [&_button]:scroll-my-24">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Tổng quan</h1>
        <p className="mt-1 text-sm text-muted">{dayLabel(data.today)}</p>
      </header>
      {isEmpty ? (
        <section className={`${surface} p-4 sm:p-5`} aria-labelledby="overview-welcome">
          <h2 id="overview-welcome" className="text-lg font-semibold">Bắt đầu từ lịch hẹn tiếp theo</h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">Lịch hẹn, nhịp 7 ngày tới và thời gian dự kiến theo Category sẽ hiện ở đây. Ghi việc vào Inbox để xếp sau.</p>
          <div className="mt-4 flex flex-wrap items-start gap-2">
            <OverviewAddEvent today={data.today} />
            <Link href="/inbox" className="button">Mở Inbox</Link>
          </div>
        </section>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
          <div className="min-w-0 space-y-5">
            <section className={`${surface} p-4`} aria-labelledby="overview-next">
              <h2 id="overview-next" className="text-sm font-medium text-muted">Tiếp theo hôm nay</h2>
              {data.next ? (
                <Link href={dayHref(data.today)} className="mt-2 block rounded hover:bg-surface-2 active:bg-surface-2">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-accent">
                    <span className="text-3xl font-semibold tabular-nums">{(data.next.until === "leave" ? data.next.leaveTime : data.next.startTime)?.slice(0, 5)}</span>
                    <span className="text-sm font-medium">{data.next.until === "leave" ? "Xuất phát" : "Bắt đầu"}</span>
                  </p>
                  <p className="mt-1 line-clamp-2 text-base font-semibold wrap-anywhere">{data.next.title}</p>
                  {data.next.until === "leave" && <p className="mt-1 text-sm text-muted">Hẹn {data.next.startTime.slice(0, 5)}, di chuyển {formatDurationVi(data.next.travelMinutes)}.</p>}
                </Link>
              ) : <p className="mt-2 text-base">Hôm nay không còn mốc sắp tới.</p>}
              {(data.openToday > 0 || data.doneToday > 0 || data.overlapsToday > 0) && <div className="mt-2 flex flex-wrap gap-x-4">
                {data.openToday > 0 && <Link className={linkClass} href={dayHref(data.today)}>{data.openToday} việc còn lại</Link>}
                {data.doneToday > 0 && <Link className={linkClass} href={dayHref(data.today)}>{data.doneToday} đã xong</Link>}
                {data.overlapsToday > 0 && <Link className={`${linkClass} text-warn-ink`} href={dayHref(data.today)}>{data.overlapsToday} trùng giờ</Link>}
              </div>}
            </section>

            {hasAttention ? <section aria-labelledby="overview-attention">
              <div className="bloc-heading-row"><h2 id="overview-attention" className="bloc-heading">Cần chú ý</h2></div>
              <div className={`${surface} divide-y divide-line`}>
                {([
                  { count: attention.overdueCount, tasks: attention.overdue, title: "Quá hạn", description: "việc quá hạn", href: "/review" },
                  { count: attention.oldInboxCount, tasks: attention.oldInbox, title: "Inbox hơn 7 ngày", description: "việc ở Inbox hơn 7 ngày", href: "/inbox" },
                ]).filter((group) => group.count > 0).map((group) => <div key={group.href} className="px-4 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-x-2"><h3 className="text-sm font-semibold">{group.title}</h3><Link href={group.href} aria-label={`Xem tất cả ${group.count} ${group.description}`} className={linkClass}>Xem tất cả ({group.count})</Link></div>
                  <ul>{group.tasks.slice(0, 3).map((task) => <li key={task.id}>
                    <Link href={group.href} className="flex min-h-11 items-center rounded py-1 text-sm hover:bg-surface-2 active:bg-surface-2"><span className="line-clamp-2 wrap-anywhere">{task.title}</span></Link>
                  </li>)}</ul>
                </div>)}
              </div>
            </section> : <p className="text-sm text-muted">Không có việc quá hạn hay nằm lâu trong Inbox.</p>}

            <section aria-labelledby="overview-upcoming">
              <div className="bloc-heading-row"><h2 id="overview-upcoming" className="bloc-heading">Lịch hẹn sắp tới</h2><Link href={calendarHref} className={linkClass}>Xem lịch</Link></div>
              {data.upcoming.length ? <ul className={`${surface} divide-y divide-line`}>
                {data.upcoming.slice(0, 3).map((item) => <li key={`${item.id}-${item.date}`}>
                  <Link href={dayHref(item.date)} className="flex min-h-16 items-start gap-3 rounded-xl px-4 py-3 hover:bg-surface-2 active:bg-surface-2">
                    <span className="w-20 shrink-0 text-sm tabular-nums"><span className="block font-medium">{item.startTime?.slice(0, 5)}</span><span className="text-muted">{dayLabel(item.date)}</span></span>
                    <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-medium wrap-anywhere">{item.title}</span><span className="mt-1 block text-xs text-muted">Đến {item.endTime?.slice(0, 5)}{item.endsNextDay && " (+1 ngày)"}</span></span>
                  </Link>
                </li>)}
              </ul> : <p className="text-sm text-muted">Chưa có lịch hẹn trong 7 ngày tới.</p>}
            </section>
          </div>

          <div className="min-w-0 space-y-5">
            <section aria-labelledby="overview-load">
              <div className="bloc-heading-row"><h2 id="overview-load" className="bloc-heading">7 ngày tới</h2></div>
              {hasLoad ? <div className={`${surface} p-3`}>
                <p id="overview-load-note" className="mb-3 text-xs leading-relaxed text-muted">Giờ đã xếp, gồm di chuyển. Rất kín: từ 8 giờ/ngày.</p>
                <ul className="grid grid-cols-7 gap-1" aria-describedby="overview-load-note">
                  {data.load.map((day) => <li key={day.date} className="min-w-0">
                    <Link href={dayHref(day.date)} aria-current={day.date === data.today ? "date" : undefined} aria-label={`${dayLabel(day.date)}${day.date === data.today ? ", hôm nay" : ""}: ${formatDurationVi(day.minutes)}, ${day.items} mục${day.minutes >= 480 ? ", rất kín" : ""}`} className={`flex h-full min-w-0 flex-col items-center rounded-lg px-0.5 py-2 text-center hover:bg-surface-2 active:bg-surface-2 ${day.date === data.today ? "bg-surface-2" : ""}`}>
                      <span className={`text-xs ${day.date === data.today ? "font-bold text-accent" : "text-muted"}`}>{WEEKDAYS_SHORT_VI[parseIsoDate(day.date).dayOfWeek]}</span>
                      <span className="mt-1 min-h-8 text-xs tabular-nums text-muted wrap-anywhere">{day.date === data.today ? "Hôm nay" : formatDayMonth(day.date)}</span>
                      <span aria-hidden="true" className="mt-3 flex h-20 w-full max-w-6 items-end border-b border-line"><span className={`w-full rounded-t-sm ${day.minutes >= 480 ? "bg-warn-ink" : "bg-accent"}`} style={{ height: `${day.minutes / loadMax * 100}%` }} /></span>
                      <span className={`mt-2 text-xs font-medium tabular-nums ${day.minutes ? "" : "text-muted"}`}>{hours(day.minutes)}</span>
                      <span className={`mt-1 text-xs leading-tight wrap-anywhere ${day.minutes >= 480 ? "text-warn-ink" : "text-muted"}`}>{day.minutes >= 480 ? "Rất kín" : "\u00a0"}</span>
                    </Link>
                  </li>)}
                </ul>
              </div> : <p className="text-sm text-muted">{data.load.some(day => day.minutes > 0) ? `${data.load.filter(day => day.minutes > 0).length} ngày đã xếp giờ trong 7 ngày tới.` : "Chưa xếp giờ trong 7 ngày tới."} <Link href={calendarHref} className="rounded text-accent underline">Mở lịch</Link></p>}
            </section>

            <section aria-labelledby="overview-week">
              <div className="bloc-heading-row flex-wrap"><h2 id="overview-week" className="bloc-heading">Tuần này</h2><div className="flex flex-wrap items-center gap-x-3">{week.doneTasks > 0 && <Link href={weekHref} className={linkClass}>{week.doneTasks} việc đã xong</Link>}<Link href={weekHref} className={linkClass}>{formatDayMonth(week.from)}–{formatDayMonth(week.to)}</Link></div></div>
              {categoryRows.length ? <div className={`${surface} p-4`}>
                <h3 className="text-sm font-semibold">Giờ theo category</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">Việc đã xong và lịch hẹn đã kết thúc; không gồm di chuyển. Đây là giờ dự kiến, không phải giờ đo thực tế.</p>
                <ul className="mt-3 space-y-1">
                  {categoryRows.map((row) => <li key={row.categoryId ?? "uncategorized"}>
                    <Link href={weekHref} className="block rounded py-2 hover:bg-surface-2 active:bg-surface-2">
                      <span className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 line-clamp-2 wrap-anywhere">{row.name}</span><span className="shrink-0 tabular-nums">{formatDurationVi(row.minutes)}</span></span>
                      <span aria-hidden="true" className="mt-2 block h-2 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full" style={{ backgroundColor: `var(--cat-${row.color})`, width: `${row.minutes / categoryMax * 100}%` }} /></span>
                    </Link>
                  </li>)}
                </ul>
              </div> : <p className="text-sm text-muted">Khi việc có giờ hoàn thành hoặc lịch hẹn kết thúc, thời gian dự kiến sẽ hiện ở đây.</p>}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
