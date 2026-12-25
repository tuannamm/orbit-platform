"use client";

import { SwipeRow } from "@/components/swipe-row";
import Link from "next/link";
import { CategoryLabel } from "@/components/category-label";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cancelOccurrence, restoreOccurrence, setTaskDone } from "@/app/actions";
import {
  ActionAlert,
  type InlineError,
  REMINDER_WARNING_TEXT,
  withReminderWarning,
} from "@/components/action-alert";
import { DatePickerDialog } from "@/components/date-picker";
import { eventDraftKey, taskDraftKey, useDraftStore } from "@/components/draft-store";
import { decidedStorageKey, readDecidedIds } from "@/components/review-storage";
import { EventForm } from "@/components/event-form";
import { TaskEditorForm } from "@/components/task-item";
import { TaskList } from "@/components/task-list";
import { useUndo } from "@/components/undo-toast";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import type { DayData, TimedItem } from "@/lib/schedule";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { mergeTimelineRows } from "@/lib/timeline";
import {
  addDaysIso,
  formatCountdownVi,
  formatDurationVi,
  parseIsoDate,
  WEEKDAYS_FULL_VI,
} from "@/lib/ui-dates";

function uniqueOverlaps(timed: TimedItem[]) {
  const seen = new Set<string>();
  const pairs: { a: string; b: string; start: string; end: string; minutes: number }[] = [];
  for (const item of timed) {
    for (const ov of item.overlaps) {
      const ids = [`${item.kind}:${item.id}`, `${ov.kind}:${ov.id}`].sort().join("|");
      const key = `${ids}:${ov.start}:${ov.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ a: item.title, b: ov.title, start: ov.start, end: ov.end, minutes: ov.minutes });
    }
  }
  return pairs;
}

function hasTypedQuickAddText(): boolean {
  const el = document.querySelector<HTMLInputElement>('form input[name="title"]');
  return Boolean(el && el.value.trim().length > 0);
}

function TimedItemRow({
  item,
  date,
  today,
  pending,
  onToggleTaskDone,
  onCancelOccurrence,
}: {
  item: TimedItem;
  date: string;
  today: string;
  pending: boolean;
  onToggleTaskDone: (id: string, done: boolean) => void;
  onCancelOccurrence: (id: string, title: string) => void;
}) {
  const { drafts, openTask, openEvent, closeDraft, registerMounted, updateTaskDraft, updateEventDraft } = useDraftStore();
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const key = item.kind === "task" ? taskDraftKey(item.id) : eventDraftKey(item.id);
  const isEditing = Boolean(drafts[key]);
  const hasOverlap = item.overlaps.length > 0;
  const categoryId = item.kind === "task" ? item.task.categoryId : item.event.categoryId;
  const repeats = item.kind === "event" && item.event.repeatsWeekly;
  const metadata = (
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
              <CategoryLabel categoryId={categoryId} />
              {repeats && <span>{categoryId ? "· " : ""}Lặp hằng tuần</span>}
              <span>{categoryId || repeats ? "· " : ""}{formatDurationVi(item.durationMinutes)}</span>
              {item.kind === "event" && item.event.location && <span className="wrap-anywhere">· {item.event.location}</span>}
            </div>
  );

  useEffect(() => registerMounted(key), [registerMounted, key]);

  function toggleEdit() {
    if (isEditing) {
      closeDraft(key);
      requestAnimationFrame(() => openButtonRef.current?.focus());
    } else if (item.kind === "task") {
      openTask(item.task, today);
    } else {
      openEvent(item.event, date, today);
    }
  }

  return (
    <SwipeRow editing={isEditing} id={item.id} title={item.title} kind={item.kind} weekly={item.kind === "event" && Boolean(item.event.repeatsWeekly)} onCancelOccurrence={() => onCancelOccurrence(item.id, item.title)} className="border-b border-line last:border-b-0">
      <div
        className={`grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-3 px-2 py-2 sm:grid-cols-[84px_minmax(0,1fr)] ${
          hasOverlap && !item.leaveTime ? "bg-warn-bg" : ""
        }`}
      >
        <div
          className={`pt-1.5 text-sm font-semibold leading-snug tabular-nums ${
            hasOverlap ? "text-warn-ink" : "text-ink"
          }`}
        >
          {item.startTime}
          <span className="block text-xs font-normal text-muted">
            đến {item.endTime}
            {item.endsNextDay ? " (+1)" : ""}
          </span>
        </div>

        <div className="flex min-w-0 items-start gap-2">
          {item.kind === "task" && (
            <label className="flex size-[44px] shrink-0 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                className="size-[20px] accent-accent"
                aria-label={`Xong: ${item.title}`}
                checked={item.done}
                disabled={pending}
                onChange={() => onToggleTaskDone(item.id, !item.done)}
              />
            </label>
          )}
          <div className="min-w-0 flex-1">
            {isEditing && drafts[key] ? (
              <div className="flex items-start gap-2">
                <textarea autoFocus aria-label={item.kind === "task" ? "Tên việc" : "Tên lịch hẹn"} name="title" rows={1} maxLength={500} value={drafts[key].fields.title} onChange={(event) => item.kind === "task" ? updateTaskDraft(item.id, { title: event.target.value }) : updateEventDraft(item.id, { title: event.target.value })} className="touch-pan-y min-h-11 min-w-0 flex-1 resize-none rounded border border-line bg-surface px-2 py-1.5 text-base font-semibold text-ink [field-sizing:content]" />
                <button type="button" className="button button-quiet h-[44px] min-h-[44px] w-[44px] px-0" aria-label="Đóng" onClick={toggleEdit}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>
              </div>
            ) : (
              <button ref={openButtonRef} type="button" className="min-h-11 w-full cursor-pointer py-1.5 text-left" aria-expanded={false} onClick={toggleEdit}>
                <span className={`block wrap-anywhere text-base font-semibold ${item.done ? "text-muted line-through" : "text-ink"}`}>{item.title}</span>

                {metadata}
              </button>
            )}

            {isEditing && metadata}
          </div>
        </div>
      </div>

      {isEditing && item.kind === "task" && (
        <TaskEditorForm
          task={item.task}
          inlineTitle
          today={today}
          onSaved={() => closeDraft(key)}
          onDeleted={() => closeDraft(key)}
          onCancel={toggleEdit}
        />
      )}
      {isEditing && item.kind === "event" && item.event.repeatsWeekly && <div className="px-3 py-2"><button type="button" className="button button-quiet" disabled={pending} onClick={() => onCancelOccurrence(item.id, item.title)}>Hủy buổi này</button></div>}
      {isEditing && item.kind === "event" && (
        <EventForm
          event={item.event}
          inlineTitle
          initialDate={date}
          today={today}
          onDone={() => closeDraft(key)}
          onCancel={toggleEdit}
        />
      )}
    </SwipeRow>
  );
}

export function DayView({
  data,
  initialNowMs,
  review = null,
}: {
  data: DayData;
  initialNowMs: number;
  review?: { userId: string; day: string; taskIds: string[] } | null;
}) {
  const router = useRouter();
  const { notify } = useUndo();

  const [decided, setDecided] = useState<{ key: string; ids: string[] } | null>(null);
  const reviewKey = review ? decidedStorageKey(review.userId, review.day) : null;
  useEffect(() => {
    if (reviewKey) queueMicrotask(() => setDecided({ key: reviewKey, ids: readDecidedIds(reviewKey) }));
  }, [reviewKey]);
  const hasOpenReview = Boolean(review && decided?.key === reviewKey && review.taskIds.some((id) => !decided.ids.includes(id)));

  const [nowMs, setNowMs] = useState(initialNowMs);
  const [addingEvent, setAddingEvent] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const jumpBtnRef = useRef<HTMLButtonElement | null>(null);
  const refreshedNextRef = useRef<string>("");
  const cancelFlightRef = useRef<Set<string>>(new Set());
  const [rowError, setRowError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();

  // Schedule exact wake-up at next displayed minute boundary or next.at, and refresh immediately on resume/focus.
  useEffect(() => {
    if (!data.next) return;
    const nextAtMs = Date.parse(data.next.at);
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = () => {
      if (timer) clearTimeout(timer);
      const currentMs = Date.now();
      setNowMs(currentMs);
      if (currentMs >= nextAtMs) {
        if (!hasTypedQuickAddText() && refreshedNextRef.current !== data.next!.at) {
          refreshedNextRef.current = data.next!.at;
          router.refresh();
        }
        return;
      }
      const msToNextMinute = 60_000 - (currentMs % 60_000) + 50;
      const msToTarget = nextAtMs - currentMs + 50;
      timer = setTimeout(tick, Math.max(250, Math.min(msToNextMinute, msToTarget)));
    };

    const onResume = () => {
      if (document.visibilityState === "visible") tick();
    };

    const initialMs = Date.now();
    const initialDelay =
      initialMs >= nextAtMs
        ? 250
        : Math.max(250, Math.min(60_000 - (initialMs % 60_000) + 50, nextAtMs - initialMs + 50));
    timer = setTimeout(tick, initialDelay);

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", tick);

    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", tick);
    };
  }, [data.next, router]);

  const isToday = data.date === data.today;
  const parsed = parseIsoDate(data.date);
  const isSunday = parsed.dayOfWeek === 0;
  const totalMinutes = data.totals.durationMinutes + data.totals.travelMinutes;
  const overlaps = uniqueOverlaps(data.timed);
  const rows = mergeTimelineRows(data.timed, data.gaps);

  const prevHref = `/?date=${addDaysIso(data.date, -1)}`;
  const nextHref = `/?date=${addDaysIso(data.date, 1)}`;

  function handleToggleTaskDone(id: string, nextDone: boolean) {
    if (pending) return;
    setRowError(null);
    startTransition(async () => {
      const res = await callTaskAction(() => setTaskDone(id, nextDone), ACTION_ERROR.update);
      if (!res.ok) {
        setRowError({ message: res.error, unauthenticated: res.code === "unauthenticated" });
      } else if (res.reminderWarning) {
        notify(REMINDER_WARNING_TEXT);
      }
    });
  }

  function handleCancelOccurrence(eventId: string, title: string) {
    const flightKey = `${eventId}:${data.date}`;
    if (cancelFlightRef.current.has(flightKey)) return;
    cancelFlightRef.current.add(flightKey);
    setRowError(null);
    startTransition(async () => {
      try {
        const res = await callTaskAction(
          () => cancelOccurrence(eventId, data.date),
          ACTION_ERROR.update,
        );
        if (!res.ok) {
          setRowError({ message: res.error, unauthenticated: res.code === "unauthenticated" });
          return;
        }
        notify(
          withReminderWarning(`Đã hủy buổi "${title}".`, res.reminderWarning),
          async () => {
            const restored = await callTaskAction(
              () => restoreOccurrence(eventId, data.date),
              ACTION_ERROR.update,
            );
            if (!restored.ok) {
              notify(restored.error, undefined, {
                unauthenticated: restored.code === "unauthenticated",
              });
            } else if (restored.reminderWarning) {
              notify(REMINDER_WARNING_TEXT);
            }
          },
        );
      } finally {
        cancelFlightRef.current.delete(flightKey);
      }
    });
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(320px,0.82fr)_minmax(0,1.38fr)] lg:items-start lg:gap-10">
      {/* Left: Calm day header, next moment card, quiet total and actions */}
      <section className="space-y-4 lg:sticky lg:top-6">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1
              className={`text-2xl font-semibold tracking-tight sm:text-3xl ${
                isSunday && !isToday ? "text-sunday" : "text-ink"
              }`}
            >
              {isToday ? "Hôm nay" : WEEKDAYS_FULL_VI[parsed.dayOfWeek]}
            </h1>
            <p className="mt-0.5 text-sm text-muted tabular-nums">
              {isToday ? (
                <>
                  <span className={isSunday ? "text-sunday" : undefined}>
                    {WEEKDAYS_FULL_VI[parsed.dayOfWeek]}
                  </span>
                  {`, ${parsed.day} tháng ${parsed.month}`}
                  {parsed.year !== parseIsoDate(data.today).year ? `, ${parsed.year}` : ""}
                </>
              ) : (
                <>
                  {`${parsed.day} tháng ${parsed.month}`}
                  {parsed.year !== parseIsoDate(data.today).year ? `, ${parsed.year}` : ""}
                </>
              )}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <Link
              href={prevHref}
              aria-label="Ngày trước"
              className="flex size-11 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </Link>
            <button
              ref={jumpBtnRef}
              type="button"
              aria-label="Chọn ngày"
              onClick={() => setJumpOpen(true)}
              className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <line x1="8" y1="3" x2="8" y2="7" />
                <line x1="16" y1="3" x2="16" y2="7" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </button>
            <Link
              href={nextHref}
              aria-label="Ngày sau"
              className="flex size-11 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </Link>
          </div>
        </header>

        {!isToday && (
          <div>
            <Link href="/" className="button button-quiet min-h-11 px-3 text-sm">
              Về hôm nay
            </Link>
          </div>
        )}

        {/* Next leave / start readout (today only) */}
        {isToday && (
          data.next ? (
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-xs font-medium text-muted sm:text-sm">
                {data.next.until === "leave" ? "Giờ xuất phát tiếp theo" : "Mục tiếp theo"}
              </p>
              <div className="my-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 sm:my-1">
                <p className="text-3xl font-semibold tracking-tight text-accent tabular-nums sm:text-4xl">
                  {data.next.until === "leave" ? data.next.leaveTime : data.next.startTime}
                </p>
                <span className="text-sm font-medium text-muted tabular-nums sm:text-base">
                  {formatCountdownVi(data.next.at, nowMs, data.next.until)}
                </span>
              </div>
              <p className="wrap-anywhere text-sm font-semibold text-ink sm:text-base">{data.next.title}</p>
              {data.next.travelMinutes > 0 && (
                <p className="mt-0.5 text-xs text-muted tabular-nums sm:text-sm">
                  Bắt đầu {data.next.startTime}, di chuyển {data.next.travelMinutes} phút.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">Hôm nay không còn mục có giờ nào sắp tới.</p>
          )
        )}

        {/* Quiet total line */}
        {totalMinutes > 0 && <p className="text-sm text-muted tabular-nums">
          Đã xếp {formatDurationVi(totalMinutes)}{data.totals.travelMinutes > 0 && `, gồm ${formatDurationVi(data.totals.travelMinutes)} di chuyển`}
        </p>}

        {/* Quiet actions row */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="button button-quiet shrink-0 px-3 sm:px-4"
            aria-expanded={addingEvent}
            onClick={() => setAddingEvent((v) => !v)}
          >
            {addingEvent ? "Đóng" : "Thêm lịch hẹn"}
          </button>
          {isToday && hasOpenReview && (
            <Link
              href="/review"
              className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline-offset-2 hover:underline"
            >
              Còn việc chưa chốt
            </Link>
          )}
        </div>

        {jumpOpen && (
          <DatePickerDialog
            title="Chuyển tới ngày"
            value={data.date}
            today={data.today}
            allowClear={false}
            anchorRef={jumpBtnRef}
            loadCounts={loadMonthCountsClient}
            onSelect={(next) => {
              setJumpOpen(false);
              requestAnimationFrame(() => jumpBtnRef.current?.focus());
              if (!next) return;
              router.push(next === data.today ? "/" : `/?date=${next}`);
            }}
            onClose={() => {
              setJumpOpen(false);
              requestAnimationFrame(() => jumpBtnRef.current?.focus());
            }}
          />
        )}
      </section>

      {/* Right: Agenda ledger */}
      <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
        {addingEvent && (
          <section className="rounded-xl border border-line bg-surface">
            <div className="px-4 pt-3">
              <h2 className="text-base font-bold text-ink">Thêm lịch hẹn mới</h2>
            </div>
            <EventForm
              initialDate={data.date}
              today={data.today}
              onDone={() => setAddingEvent(false)}
              onCancel={() => setAddingEvent(false)}
            />
          </section>
        )}

        {rowError && <ActionAlert error={rowError} />}

        {/* Overlap warnings (amber-ochre, non-blocking) */}
        {overlaps.length > 0 && (
          <div role="alert" className="rounded-xl border border-warn-line bg-warn-bg px-3 py-2.5 text-warn-ink sm:px-4 sm:py-3">
            <div className="flex items-start gap-2">
              <svg
                className="mt-0.5 size-5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
              </svg>
              <p className="text-sm font-bold sm:text-base">Cảnh báo trùng giờ (tính cả di chuyển)</p>
            </div>
            <ul className="mt-1 space-y-1 text-xs sm:text-sm">
              {overlaps.map((ov, i) => (
                <li key={i} className="wrap-anywhere tabular-nums">
                  Từ {ov.start} đến {ov.end} ({ov.minutes} phút): &ldquo;{ov.a}&rdquo; chạm &ldquo;{ov.b}&rdquo;.
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Timeline — leave rows, start rows, and gaps sorted independently by real moment */}
        <section>
          <div className="bloc-heading-row">
            <h2 className="bloc-heading">Lịch hẹn và việc có giờ</h2>
            <span className="bloc-count">{data.timed.length} mục</span>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-muted">
              Chưa có lịch hẹn hay việc có giờ cho {isToday ? "hôm nay" : "ngày này"}.
            </p>
          ) : (
            <ol className="overflow-hidden rounded-xl border border-line bg-surface">
              {rows.map((row) => {
                if (row.kind === "gap") {
                  return (
                    <li
                      key={row.key}
                      className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 border-b border-dashed border-line bg-bg/50 px-2 py-2 text-quiet sm:grid-cols-[84px_minmax(0,1fr)]"
                    >
                      <span className="text-sm font-medium tabular-nums">{row.gap.start}</span>
                      <span className="text-sm font-medium">Trống {formatDurationVi(row.gap.minutes)}</span>
                    </li>
                  );
                }

                const item = row.item;
                const hasOverlap = item.overlaps.length > 0;

                if (row.kind === "leave") {
                  return (
                    <li
                      key={row.key}
                      className={`grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-3 border-b border-dashed px-2 py-2 sm:grid-cols-[84px_minmax(0,1fr)] ${
                        hasOverlap ? "border-warn-line bg-warn-bg text-warn-ink" : "border-line bg-surface-2 text-ink"
                      }`}
                    >
                      <div className="text-base font-semibold leading-tight tabular-nums">
                        {item.leaveTime}
                        <span className="block text-xs font-normal text-muted">
                          {item.leavesPreviousDay ? "hôm trước" : `${item.travelMinutes} phút`}
                        </span>
                      </div>
                      <div className="min-w-0 text-sm">
                        <p className="wrap-anywhere font-semibold">
                          Xuất phát: {item.title}
                          {hasOverlap ? " (trùng giờ)" : ""}
                        </p>
                        {item.kind === "event" && item.event.location && (
                          <p className="wrap-anywhere text-xs opacity-90">{item.event.location}</p>
                        )}
                      </div>
                    </li>
                  );
                }

                return (
                  <TimedItemRow
                    key={row.key}
                    item={item}
                    date={data.date}
                    today={data.today}
                    pending={pending}
                    onToggleTaskDone={handleToggleTaskDone}
                    onCancelOccurrence={handleCancelOccurrence}
                  />
                );
              })}
            </ol>
          )}
        </section>

        {/* Overdue (only populated on today) */}
        {isToday && data.overdue.length > 0 && (
          <TaskList title="Quá hạn" tasks={data.overdue} today={data.today} />
        )}

        {/* Untimed tasks */}
        <TaskList
          title="Việc không có giờ"
          tasks={data.untimed}
          today={data.today}
          empty={
            isToday
              ? "Chưa có việc không giờ cho hôm nay. Mở Inbox để chọn việc."
              : "Chưa có việc không giờ cho ngày này."
          }
        />

        {/* Completed on this date (from another planned date or untimed) */}
        {data.completed.length > 0 && (
          <TaskList
            title={isToday ? "Đã xong hôm nay" : "Đã xong ngày này"}
            tasks={data.completed}
            today={data.today}
          />
        )}
      </div>
    </div>
  );
}
