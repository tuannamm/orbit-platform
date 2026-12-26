"use client";

import { useMessages, useLocale } from "@/lib/i18n/provider";

import { SwipeRow } from "@/components/swipe-row";
import Link from "next/link";
import { ItemTitle } from "./item-title";
import { ProjectLabel } from "./project-label";
import { RepeatMark } from "./repeat-mark";
import { ChecklistMark } from "./checklist";
import { CategoryLabel } from "@/components/category-label";
import { useRouter, useSearchParams } from "next/navigation";
import { MatrixView } from "./matrix-view";
import { isTodayTask, QUADRANTS } from "@/lib/matrix";
import type { Task } from "@/db/schema";
import { useEffect, useRef, useState, useTransition } from "react";
import { cancelOccurrence, restoreOccurrence, setTaskDone } from "@/app/actions";
import {
  ActionAlert,
  type InlineError,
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
  parseIsoDate,
} from "@/lib/ui-dates";

import { formatCompactDate, formatCountdown, formatDateCompact, formatDuration, formatFullDateAria, formatHours, formatTime } from "@/lib/i18n/format";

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
  const m = useMessages();
  const locale = useLocale();
  const { drafts, openTask, openEvent, closeDraft, registerMounted, updateTaskDraft, updateEventDraft } = useDraftStore();
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const key = item.kind === "task" ? taskDraftKey(item.id) : eventDraftKey(item.id);
  const isEditing = Boolean(drafts[key]);
  const hasOverlap = item.overlaps.length > 0;
  const categoryId = item.kind === "task" ? item.task.categoryId : item.event.categoryId;
  const repeats = item.kind === "event" && item.event.repeatsWeekly;
  const taskRepeats = item.kind === "task" && Boolean(item.task.repeatsWeekly);
  const hasChecklist = item.kind === "task" && (item.task.checklist?.length ?? 0) > 0;
  const hasProject = item.kind === "task" && Boolean(item.task.projectName);
  const metadata = (
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
              {taskRepeats && <RepeatMark />}
              {item.kind === "task" && <ChecklistMark items={item.task.checklist} />}
              {item.kind === "task" && <ProjectLabel name={item.task.projectName} />}
              <CategoryLabel categoryId={categoryId} />
              {repeats && <span>{categoryId ? "· " : ""}{m.dayView.repeatsWeekly}</span>}
              {item.durationMinutes ? (
                <span>
                  {categoryId || repeats || taskRepeats || hasChecklist || hasProject ? "· " : ""}
                  {locale === "en" ? (
                    <>
                      <span className="sr-only">{formatHours(item.durationMinutes, locale, "long")}</span>
                      <span aria-hidden="true">{formatHours(item.durationMinutes, locale)}</span>
                    </>
                  ) : (
                    formatHours(item.durationMinutes, locale)
                  )}
                </span>
              ) : item.kind === "task" ? (
                <span className="text-quiet">
                  {categoryId || repeats || taskRepeats || hasChecklist || hasProject ? "· " : ""}
                  {m.estimate.missing}
                </span>
              ) : null}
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
          {formatTime(item.startTime, locale)}
          <span className="block text-xs font-normal text-muted">
            {m.dayView.until} {formatTime(item.endTime, locale)}
            {item.endsNextDay ? " (+1)" : ""}
          </span>
        </div>

        <div className="flex min-w-0 items-start gap-2">
          {item.kind === "task" && (
            <label className="flex size-[44px] shrink-0 cursor-pointer items-center justify-center">
              <input
                type="checkbox"
                className="size-[20px] accent-accent"
                aria-label={m.dayView.doneLabel(item.title)}
                checked={item.done}
                disabled={pending}
                onChange={() => onToggleTaskDone(item.id, !item.done)}
              />
            </label>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <ItemTitle
                open={isEditing}
                value={drafts[key]?.fields.title ?? item.title}
                savedValue={drafts[key]?.item.title ?? item.title}
                label={item.kind === "task" ? m.dayView.taskTitle : m.dayView.appointmentTitle}
                buttonRef={openButtonRef}
                onOpen={toggleEdit}
                onChange={title => item.kind === "task" ? updateTaskDraft(item.id, { title }) : updateEventDraft(item.id, { title })}
                titleErrorVersion={drafts[key]?.titleErrorVersion}
                titleClassName={`font-semibold ${item.done ? "text-muted line-through" : "text-ink"}`}
                metadata={metadata}
              />
              {isEditing && <button type="button" className="button button-quiet h-[44px] min-h-[44px] w-[44px] px-0" aria-label={m.dayView.close} onClick={toggleEdit}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>}
            </div>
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
      {isEditing && item.kind === "event" && item.event.repeatsWeekly && <div className="px-3 py-2"><button type="button" className="button button-quiet" disabled={pending} onClick={() => onCancelOccurrence(item.id, item.title)}>{m.dayView.cancelOccurrence}</button></div>}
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
  matrixTasks = [],
  review = null,
}: {
  data: DayData;
  initialNowMs: number;
  matrixTasks?: Task[];
  review?: { userId: string; day: string; taskIds: string[] } | null;
}) {
  const m = useMessages();
  const locale = useLocale();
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
  const newEventSave = useRef<(() => Promise<boolean>) | null>(null);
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
  const shortWeekday = locale === "en" && data.date.slice(0, 4) !== data.today.slice(0, 4);
  const params = useSearchParams();
  const requestedQuadrant = params.get("quadrant");
  const showOverview = isToday && matrixTasks.some(task => isTodayTask(task, data.today));
  const hasSelectedQuadrant = showOverview && (requestedQuadrant === "unsorted" || QUADRANTS.some(key => key === requestedQuadrant));
  const [matrixListTarget, setMatrixListTarget] = useState<HTMLDivElement | null>(null);
  const previousDay = useRef(data.date);
  useEffect(() => {
    if (previousDay.current === data.date) return;
    previousDay.current = data.date;
    const next = new URL(window.location.href);
    if (next.searchParams.has("quadrant")) {
      next.searchParams.delete("quadrant");
      window.history.replaceState(null, "", next);
    }
  }, [data.date]);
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
        notify(m.actionAlert.reminderWarning);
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
          withReminderWarning(m.dayView.occurrenceCanceled(title), res.reminderWarning, m.actionAlert.reminderWarning),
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
              notify(m.actionAlert.reminderWarning);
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
      <section className="space-y-3 lg:sticky lg:top-6">
        <header className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
          <h1
            aria-label={formatFullDateAria(data.date, data.today, undefined, true, locale)}
            className="flex min-w-0 items-baseline gap-x-1.5 overflow-hidden whitespace-nowrap min-[360px]:gap-x-2"
          >
            <span
              className={`text-xl font-semibold tracking-tight min-[390px]:text-2xl ${
                isSunday && !isToday ? "text-sunday" : "text-ink"
              }`}
            >
              {isToday ? (
                m.dayView.today
              ) : shortWeekday ? (
                m.dates.weekdaysShort[parsed.dayOfWeek]
              ) : (
                <>
                  <span className="min-[360px]:hidden">{m.dates.weekdaysShort[parsed.dayOfWeek]}</span>
                  <span className="hidden min-[360px]:inline">{m.dates.weekdaysFull[parsed.dayOfWeek]}</span>
                </>
              )}
            </span>
            <span className="text-xs font-normal text-muted tabular-nums min-[360px]:text-sm">
              {isToday ? (
                <>
                  <span className={isSunday ? "text-sunday" : undefined}>
                    {m.dates.weekdaysShort[parsed.dayOfWeek]}
                  </span>
                  {formatCompactDate(data.date, locale, data.today).slice(m.dates.weekdaysShort[parsed.dayOfWeek].length)}
                </>
              ) : (
                formatDateCompact(data.date, data.today, locale)
              )}
            </span>
          </h1>

          <div className="flex shrink-0 items-center">
            <Link
              href={prevHref}
              aria-label={m.dayView.previousDay}
              className="flex size-11 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </Link>
            <button
              ref={jumpBtnRef}
              type="button"
              aria-label={m.dayView.chooseDate}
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
              aria-label={m.dayView.nextDay}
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
              {m.dayView.backToToday}
            </Link>
          </div>
        )}

        {/* Next leave / start readout (today only) */}
        {isToday && (
          data.next ? showOverview ? (
            <div data-next-compact="" className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
              <span className="sr-only">{data.next.until === "leave" ? m.dayView.nextLeave : m.dayView.nextItem}</span>
              <span className="shrink-0 text-lg font-semibold text-accent tabular-nums">{formatTime(data.next.until === "leave" ? data.next.leaveTime! : data.next.startTime, locale)}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{data.next.title}</span>
              <span className="shrink-0 text-xs text-muted">{formatCountdown(data.next.at, nowMs, data.next.until, locale)}</span>
            </div>
          ) : (
            <div className="rounded-xl border border-line bg-surface p-4">
              <p className="text-xs font-medium text-muted sm:text-sm">
                {data.next.until === "leave" ? m.dayView.nextLeave : m.dayView.nextItem}
              </p>
              <div className="my-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 sm:my-1">
                <p className="text-3xl font-semibold tracking-tight text-accent tabular-nums sm:text-4xl">
                  {formatTime(data.next.until === "leave" ? data.next.leaveTime! : data.next.startTime, locale)}
                </p>
                <span className="text-sm font-medium text-muted tabular-nums sm:text-base">
                  {formatCountdown(data.next.at, nowMs, data.next.until, locale)}
                </span>
              </div>
              <p className="wrap-anywhere text-sm font-semibold text-ink sm:text-base">{data.next.title}</p>
              {data.next.travelMinutes > 0 && (
                <p className="mt-0.5 text-xs text-muted tabular-nums sm:text-sm">
                  {m.dayView.nextTravel(formatTime(data.next.startTime, locale), data.next.travelMinutes)}
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted">{m.dayView.noUpcoming}</p>
          )
        )}

        {showOverview && <MatrixView tasks={matrixTasks} today={data.today} overview listTarget={matrixListTarget} beforeNavigate={async () => newEventSave.current ? newEventSave.current() : true} />}

        {!hasSelectedQuadrant && <>
        {/* Quiet total line */}
        {totalMinutes > 0 && <p className="text-sm text-muted tabular-nums">
          {m.dayView.scheduled(formatHours(totalMinutes, locale), data.totals.travelMinutes > 0 ? formatDuration(data.totals.travelMinutes, locale) : null)}
        </p>}

        {/* Quiet actions row */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="button button-quiet shrink-0 px-3 sm:px-4"
            aria-expanded={addingEvent}
            onClick={() => setAddingEvent((v) => !v)}
          >
            {addingEvent ? m.dayView.close : m.dayView.addAppointment}
          </button>
          {isToday && hasOpenReview && (
            <Link
              href="/review"
              className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline-offset-2 hover:underline"
            >
              {m.dayView.pendingReview}
            </Link>
          )}
        </div>

        </>}

        {jumpOpen && (
          <DatePickerDialog
            title={m.dayView.goToDate}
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
        <div ref={setMatrixListTarget} className="empty:hidden" />
        {!hasSelectedQuadrant && <>
        {addingEvent && (
          <section className="rounded-xl border border-line bg-surface">
            <div className="px-4 pt-3">
              <h2 className="text-base font-bold text-ink">{m.dayView.newAppointment}</h2>
            </div>
            <EventForm
              initialDate={data.date}
              saveRef={newEventSave}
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
              <p className="text-sm font-bold sm:text-base">{m.dayView.overlapWarning}</p>
            </div>
            <ul className="mt-1 space-y-1 text-xs sm:text-sm">
              {overlaps.map((ov, i) => (
                <li key={i} className="wrap-anywhere tabular-nums">
                  {m.common.overlap(ov.start, ov.end, ov.minutes, ov.a, ov.b)}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Timeline — leave rows, start rows, and gaps sorted independently by real moment */}
        <section>
          <div className="bloc-heading-row">
            <h2 className="bloc-heading">{m.dayView.timedItems}</h2>
            <span className="bloc-count">{m.common.items(data.timed.length)}</span>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-muted">
              {m.common.emptyTimed(isToday)}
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
                      <span className="text-sm font-medium tabular-nums">{formatTime(row.gap.start, locale)}</span>
                      <span className="text-sm font-medium">
                        {locale === "en" ? (
                          <>
                            <span className="sr-only">{m.dayView.freeTime(formatHours(row.gap.minutes, locale, "long"))}</span>
                            <span aria-hidden="true">{m.dayView.freeTime(formatHours(row.gap.minutes, locale))}</span>
                          </>
                        ) : (
                          m.dayView.freeTime(formatHours(row.gap.minutes, locale))
                        )}
                      </span>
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
                        {item.leaveTime && formatTime(item.leaveTime, locale)}
                        <span className="block text-xs font-normal text-muted">
                          {item.leavesPreviousDay ? m.dayView.previousDayLabel : m.common.minutes(item.travelMinutes)}
                        </span>
                      </div>
                      <div className="min-w-0 text-sm">
                        <p className="wrap-anywhere font-semibold">
                          {m.dayView.leaveItem(item.title, hasOverlap)}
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
          <TaskList title={m.dayView.overdue} tasks={data.overdue} today={data.today} />
        )}

        {/* Untimed tasks */}
        <TaskList
          title={m.dayView.untimedTasks}
          tasks={data.untimed}
          today={data.today}
          empty={
            isToday
              ? m.dayView.emptyUntimedToday
              : m.dayView.emptyUntimedDay
          }
        />

        {/* Completed on this date (from another planned date or untimed) */}
        {data.completed.length > 0 && (
          <TaskList
            title={isToday ? m.dayView.doneToday : m.dayView.doneOnDay}
            tasks={data.completed}
            today={data.today}
          />
        )}
      </>}
      </div>
    </div>
  );
}
