"use client";

import { EmptyState } from "@/components/empty-state";
import { clock } from "@/lib/course";

import { useMessages, useLocale } from "@/lib/i18n/provider";

import { SwipeRow } from "@/components/swipe-row";
import Link from "next/link";
import { ItemTitle } from "./item-title";
import { RowEditor } from "./row-editor";
import { ProjectLabel } from "./project-label";
import { RepeatMark } from "./repeat-mark";
import { ChecklistMark, flushChecklist } from "./checklist";
import { TaskFilesMark } from "./task-files";
import { CategoryLabel } from "@/components/category-label";
import { useRouter, useSearchParams } from "next/navigation";
import { OverlapWarning } from "./overlap-warning";
import { uniqueOverlaps } from "@/lib/overlaps";
import { TITLE_DOUBLE_TAP_MS } from "@/lib/item-title";
import { revealInColumn } from "@/lib/scroll-column";
import { CalendarDialog } from "./calendar-add";
import { DayStats } from "./day-stats";
import { useSaveDrafts } from "./use-save-drafts";
import { dayTabs, dayTabContents, resolveDayTab, type DayTab } from "@/lib/day-tabs";
import { MatrixView } from "./matrix-view";
import { QUADRANTS } from "@/lib/matrix";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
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

import { formatCountdown, formatDateCompact, formatFullDateAria, formatDuration, formatHours, formatTime } from "@/lib/i18n/format";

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
  const metadata = (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted tabular-nums">
              {item.kind === "task" && item.task.projectName && <span className="flex w-full"><ProjectLabel projectId={item.task.projectId} name={item.task.projectName} /></span>}
              {item.kind === "task" && item.task.repeatsWeekly && <RepeatMark />}
              {item.kind === "task" && <ChecklistMark items={item.task.checklist} />}
              {item.kind === "task" && <TaskFilesMark count={item.task.fileCount} />}
              <CategoryLabel categoryId={categoryId} />
              {repeats && <span>{m.dayView.repeatsWeekly}</span>}
              {item.durationMinutes ? (
                <span>
                  {item.kind === "event" ? formatDuration(item.durationMinutes, locale) : item.task.videoSeconds ? clock(item.task.videoSeconds) : locale === "en" ? (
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
                  {m.estimate.missing}
                </span>
              ) : null}
              {item.kind === "event" && item.event.location && <span className="wrap-anywhere">{item.event.location}</span>}
              {item.leaveTime && (
                <span className="hidden w-full text-xs text-muted tabular-nums min-[960px]:block">
                  {m.dayView.leaveWord}{" "}
                  <span className={`font-semibold ${hasOverlap ? "text-warn-ink" : "text-accent"}`}>
                    {formatTime(item.leaveTime, locale)}
                  </span>
                  {" · "}
                  {item.leavesPreviousDay ? m.dayView.previousDayLabel : formatDuration(item.travelMinutes, locale)}
                </span>
              )}
            </div>
  );

  useEffect(() => registerMounted(key), [registerMounted, key]);

  async function toggleEdit() {
    if (isEditing) {
      if (item.kind === "task" && !await flushChecklist(item.id)) return;
      closeDraft(key);
      requestAnimationFrame(() => openButtonRef.current?.focus({ preventScroll: true }));
    } else if (item.kind === "task") {
      openTask(item.task, today);
    } else {
      openEvent(item.event, date, today);
    }
  }

  return (
    <SwipeRow task={item.kind === "task" ? item.task : undefined} overlap={hasOverlap} editing={isEditing} id={item.id} title={item.title} kind={item.kind} weekly={item.kind === "event" && Boolean(item.event.repeatsWeekly)} onCancelOccurrence={() => onCancelOccurrence(item.id, item.title)} className="border-b border-line last:border-b-0">
      <div
        data-timed-item={`${item.kind}:${item.id}`}
        className={`grid grid-cols-[56px_minmax(0,1fr)] items-start pl-3 pr-1 py-1.5 min-[960px]:py-0.5 ${
          hasOverlap ? "bg-warn-bg" : ""
        }`}
      >
        <div
          className={`pt-1.5 text-sm font-semibold leading-snug tabular-nums ${
            hasOverlap ? "text-warn-ink" : "text-ink"
          }`}
        >
          {formatTime(item.startTime, locale)}
          <span className="block text-xs font-normal text-muted">
            <span className="sr-only">{m.dayView.until} </span>{formatTime(item.endTime, locale)}
            {item.endsNextDay ? " (+1)" : ""}
          </span>
        </div>

        <div className="flex min-w-0 items-start">
          {item.kind === "task" ? (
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
          ) : (
            <span className="flex size-[44px] shrink-0 items-center justify-center text-muted" aria-hidden="true">
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start">
              <ItemTitle
                closeOnTap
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
              <button type="button" className="row-toggle" aria-label={isEditing ? m.dayView.close : item.title} aria-expanded={isEditing} onClick={() => void toggleEdit()}><svg className="row-chevron size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
            </div>
          </div>
        </div>
      </div>

      <RowEditor open={isEditing}>
      {item.kind === "task" && (
        <TaskEditorForm
          task={item.task}
          inlineTitle
          today={today}
          onSaved={() => closeDraft(key)}
          onDeleted={() => closeDraft(key)}
          onCancel={toggleEdit}
        />
      )}
      {item.kind === "event" && item.event.repeatsWeekly && <div className="px-3 py-2"><button type="button" className="button button-quiet" disabled={pending} onClick={() => onCancelOccurrence(item.id, item.title)}>{m.dayView.cancelOccurrence}</button></div>}
      {item.kind === "event" && (
        <EventForm
          event={item.event}
          inlineTitle
          initialDate={date}
          today={today}
          onDone={() => closeDraft(key)}
          onCancel={toggleEdit}
        />
      )}
      </RowEditor>
    </SwipeRow>
  );
}

export function DayView({
  data,
  initialNowMs,
  contained = false,
  review = null,
}: {
  data: DayData;
  initialNowMs: number;
  contained?: boolean;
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
  const [addingDate, setAddingDate] = useState<string | null>(null);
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

  const agendaRef = useRef<HTMLDivElement>(null);
  const [desktop, setDesktop] = useState(false);
  const revealedForms = useRef(new WeakSet<HTMLFormElement>());
  const initializedScroll = useRef<string | null>(null);
  useEffect(() => {
    const column = agendaRef.current;
    if (!contained || !column) return;
    const media = window.matchMedia("(min-width: 960px)");
    const initialize = () => {
      setDesktop(media.matches);
      if (!media.matches || initializedScroll.current === data.date) return;
      initializedScroll.current = data.date;
      column.scrollTop = 0;
      if (data.date !== data.today || !data.next || new URLSearchParams(location.search).has("quadrant")) return;
      const rows = Array.from(column.querySelectorAll<HTMLElement>("[data-timed-item]"));
      const index = rows.findIndex(row => row.dataset.timedItem === `${data.next!.kind}:${data.next!.id}`);
      if (index >= 0) revealInColumn(rows[Math.max(0, index - 1)], true);
    };
    initialize();
    media.addEventListener("change", initialize);
    const seen = revealedForms.current;
    const revealTimers = new Set<ReturnType<typeof setTimeout>>();
    const revealEditors = () => {
      for (const form of column.querySelectorAll("form")) {
        // RowEditor owns reveal timing and scroll position throughout its movement.
        if (form.closest(".row-editor") || seen.has(form)) continue;
        seen.add(form);
        // Keep the name stationary until a possible second tap has finished.
        const timer = setTimeout(() => {
          revealTimers.delete(timer);
          if (!form.isConnected) return;
          const focused = document.activeElement;
          const target = focused instanceof HTMLElement && form.contains(focused) ? focused : form.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button");
          revealInColumn(target ?? form);
        }, TITLE_DOUBLE_TAP_MS + 16);
        revealTimers.add(timer);
      }
    };
    const observer = new MutationObserver(revealEditors);
    observer.observe(column, { childList: true, subtree: true });
    let keyboardFocus = false;
    const onPointerDown = () => { keyboardFocus = false; };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Tab") keyboardFocus = true; };
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.closest(".day-schedule-heading, .bloc-heading-row")) return;
      // Text inputs match :focus-visible even when a mouse or finger focuses them.
      if (!keyboardFocus || !target.matches(":focus-visible")) return;
      revealInColumn(target);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    column.addEventListener("focusin", onFocus);
    return () => {
      media.removeEventListener("change", initialize);
      observer.disconnect();
      for (const timer of revealTimers) clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      column.removeEventListener("focusin", onFocus);
    };
  }, [contained, data.date, data.today, data.next]);

  const isToday = data.date === data.today;
  const params = useSearchParams();
  const requestedQuadrant = params.get("quadrant");
  const showOverview = contained;
  const hasSelectedQuadrant = showOverview && (requestedQuadrant === "unsorted" || QUADRANTS.some(key => key === requestedQuadrant));
  const [matrixListTarget, setMatrixListTarget] = useState<HTMLDivElement | null>(null);
  const [desktopTabsTarget, setDesktopTabsTarget] = useState<HTMLDivElement | null>(null);
  const previousDay = useRef(data.date);
  useEffect(() => {
    if (previousDay.current === data.date) return;
    previousDay.current = data.date;
    setAddingDate(null);
    const next = new URL(window.location.href);
    if (next.searchParams.has("quadrant")) {
      next.searchParams.delete("quadrant");
      window.history.replaceState(null, "", next);
    }
  }, [data.date]);
  const parsed = parseIsoDate(data.date);
  const isSunday = parsed.dayOfWeek === 0;
  const contents = dayTabContents(data);
  const tabs = dayTabs(showOverview, desktop);
  const rawTab = resolveDayTab(params.get("tab"), showOverview, params.has("date"), false);
  const tab = resolveDayTab(params.get("tab"), showOverview, params.has("date"), desktop);
  const overlaps = uniqueOverlaps(contents.schedule);
  const rows = mergeTimelineRows(contents.schedule, data.gaps);
  const saveDrafts = useSaveDrafts(data.today, setRowError);
  const previousLocations = useRef<{ date: string; locations: Map<string, DayTab> } | null>(null);
  useEffect(() => {
    const locations = new Map<string, DayTab>();
    for (const item of contents.schedule) locations.set(item.id, "schedule");
    for (const task of contents.tasks) locations.set(task.id, "tasks");
    for (const task of contents.done) locations.set(task.id, "done");
    if (window.matchMedia("(max-width: 959px)").matches && previousLocations.current?.date === data.date) {
      for (const [id, destination] of locations) {
        const before = previousLocations.current.locations.get(id);
        if (before === tab && destination !== before) notify(m.dayTabs.moved(m.dayTabs[destination]));
      }
    }
    previousLocations.current = { date: data.date, locations };
  }, [data, tab, notify, m, contents.schedule, contents.tasks, contents.done]);
  const tabFlight = useRef(false);
  const panelClass = (name: DayTab) =>
    name === "overview"
      ? rawTab === "overview" ? "" : "hidden min-[960px]:block"
      : hasSelectedQuadrant
        ? rawTab === name ? "min-[960px]:hidden" : "hidden"
        : name === "schedule"
          ? rawTab === "schedule" ? "" : rawTab === "overview" ? "hidden min-[960px]:block" : "hidden"
          : rawTab === name ? "" : "hidden";
  const hrefForDate = (date: string) => `/?date=${date}&tab=${tab}`;
  const prevHref = hrefForDate(addDaysIso(data.date, -1));
  const nextHref = hrefForDate(addDaysIso(data.date, 1));

  async function selectTab(next: DayTab, focus = false): Promise<boolean> {
    if (next === tab) return true;
    if (tabFlight.current) return false;
    tabFlight.current = true;
    try {
      setRowError(null);
      if (newEventSave.current && !await newEventSave.current()) return false;
      if (!await saveDrafts()) return false;
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url);
      if (focus) requestAnimationFrame(() => document.getElementById(`day-tab-${next}`)?.focus());
      return true;
    } finally { tabFlight.current = false; }
  }

  const tabList = (
    <div data-keep-editors="" role="tablist" aria-label={m.dayView.today} className={`flex rounded-xl border border-line bg-surface p-1 ${desktop ? "min-w-0 flex-1" : "min-[960px]:hidden"}`}>
      {tabs.map(name => <button key={name} id={`day-tab-${name}`} role="tab" type="button" aria-selected={tab === name} aria-controls={`day-panel-${name}`} tabIndex={tab === name ? 0 : -1}
        className="min-h-11 min-w-0 flex-auto cursor-pointer whitespace-nowrap rounded-lg px-1 text-sm text-muted aria-selected:bg-surface-2 aria-selected:font-semibold aria-selected:text-accent min-[960px]:px-2"
        onClick={() => void selectTab(name)}
        onKeyDown={event => {
          const index = tabs.indexOf(tab);
          const target = event.key === "ArrowRight" ? tabs[(index + 1) % tabs.length] : event.key === "ArrowLeft" ? tabs[(index + tabs.length - 1) % tabs.length] : event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : null;
          if (target) { event.preventDefault(); void selectTab(target, true); }
        }}>
        {m.dayTabs[name]}{name !== "overview" && <span className="ml-1 text-xs font-normal tabular-nums">{contents.counts[name]}</span>}
        {name === "schedule" && overlaps.length > 0 && <><span aria-hidden="true" className="ml-1 inline-block size-1.5 rounded-full bg-warn-ink align-middle" /><span className="sr-only">{m.dayView.overlapWarning}</span></>}
      </button>)}
    </div>
  );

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
    <div className={`${contained ? "day-workspace " : ""}grid grid-cols-1 gap-4 min-[960px]:grid-cols-[minmax(320px,0.82fr)_minmax(0,1.38fr)] min-[960px]:items-start min-[960px]:gap-10`}>
      {/* Left: Calm day header, next moment card, quiet total and actions */}
      <section role={contained && desktop ? "region" : undefined} aria-label={contained && desktop ? m.dayTabs.overview : undefined} tabIndex={contained && desktop ? 0 : undefined} className="day-column space-y-3 min-[960px]:sticky min-[960px]:top-6" data-day-scroll={contained ? "" : undefined}>
        <header className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
          <h1
            aria-label={formatFullDateAria(data.date, data.today, undefined, true, locale)}
            className="flex min-w-0 flex-wrap items-baseline gap-x-1 min-[360px]:gap-x-2"
          >
            <span
              className={`${isToday ? "text-xl" : "text-sm min-[360px]:text-xl"} font-semibold tracking-tight min-[390px]:text-2xl ${
                isSunday && !isToday ? "text-sunday" : "text-ink"
              }`}
            >
              {isToday ? (
                m.dayView.today
              ) : (
                m.dates.weekdaysHeading[parsed.dayOfWeek]
              )}
            </span>
            <span className="text-xs font-normal text-muted tabular-nums min-[360px]:text-sm">
              {isToday ? (
                <>
                  <span className={isSunday ? "text-sunday" : undefined}>
                    {m.dates.weekdaysHeading[parsed.dayOfWeek]}
                  </span>
                  {", "}{formatDateCompact(data.date, data.today, locale)}
                </>
              ) : (
                formatDateCompact(data.date, data.today, locale)
              )}
            </span>
          </h1>

          <div className="flex shrink-0 items-center">
            {!isToday && <Link href={hrefForDate(data.today)} className="flex min-h-11 items-center rounded-lg px-1 text-[11px] font-medium text-accent min-[360px]:px-1.5 min-[360px]:text-xs">{m.dayTabs.today}</Link>}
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
            {contained && <button type="button" aria-label={m.calendarView.add} aria-haspopup="dialog"
              className="button button-primary size-11 p-0"
              onClick={() => setAddingDate(data.date)}
              onKeyDown={event => { if (event.key === "Escape") setAddingDate(null); }}>
              <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M11 21H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5M8 3v4m8-4v4M3 10h18m-3 4v8m-4-4h8" /></svg>
            </button>}
          </div>
        </header>
        {addingDate === data.date && <CalendarDialog editor={{ date: addingDate }} today={data.today}
          close={() => { setAddingDate(null); router.refresh(); }} />}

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
          ) : null
        )}

        {desktop && desktopTabsTarget ? createPortal(tabList, desktopTabsTarget) : tabList}
        {rowError && <ActionAlert error={rowError} />}
        {showOverview && <div id="day-panel-overview" role="tabpanel" aria-labelledby="day-tab-overview" tabIndex={0} className={`${panelClass("overview")} space-y-3`}>
          <DayStats data={data} />
          <MatrixView tasks={[...contents.tasks, ...contents.schedule.flatMap(item => item.kind === "task" ? [item.task] : [])]} today={data.today} overview={isToday ? "today" : "day"} listTarget={matrixListTarget} beforeNavigate={async () => newEventSave.current ? newEventSave.current() : true} />
        </div>}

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
              router.push(hrefForDate(next));
            }}
            onClose={() => {
              setJumpOpen(false);
              requestAnimationFrame(() => jumpBtnRef.current?.focus());
            }}
          />
        )}
      </section>

      {/* Right: Agenda ledger */}
      <div data-day-agenda="" className="day-column day-agenda flex min-w-0 flex-col gap-5 sm:gap-6 min-[960px]:gap-2.5">
        <div className={hasSelectedQuadrant ? "hidden" : "hidden shrink-0 items-center gap-2 min-[960px]:flex"}>
          <div ref={setDesktopTabsTarget} className="flex min-w-0 flex-1" />
          <button
            type="button"
            className="button button-quiet shrink-0 px-3 text-sm"
            aria-expanded={addingEvent}
            onClick={() => {
              if (addingEvent) setAddingEvent(false);
              else if (tab !== "schedule") void selectTab("schedule").then(ok => { if (ok) setAddingEvent(true); });
              else setAddingEvent(true);
            }}
          >
            {addingEvent ? m.dayView.close : m.dayView.addAppointment}
          </button>
        </div>
        <div ref={agendaRef} role={contained && desktop ? "region" : undefined} aria-label={contained && desktop ? (hasSelectedQuadrant ? isToday ? m.todayMatrix.title : m.todayMatrix.dayTitle : m.dayTabs[tab]) : undefined} tabIndex={contained && desktop ? 0 : undefined} data-day-scroll={contained ? "" : undefined} className="day-agenda-body flex min-w-0 flex-col gap-5 sm:gap-6 min-[960px]:min-h-0 min-[960px]:flex-1 min-[960px]:overflow-y-auto min-[960px]:overflow-x-hidden">
        <div ref={setMatrixListTarget} className="empty:hidden" />
        <div id="day-panel-schedule" role="tabpanel" aria-labelledby="day-tab-schedule" tabIndex={0} className={`${panelClass("schedule")} space-y-4 min-[960px]:space-y-2`}>
          {!showOverview && <DayStats data={data} />}
          <div className="day-schedule-heading flex items-center justify-between gap-2 min-[960px]:hidden">
            <h2 className="bloc-heading">{m.dayView.timedItems}</h2>
            <button type="button" className="button button-quiet shrink-0 px-3 text-sm" aria-expanded={addingEvent} onClick={() => setAddingEvent(value => !value)}>{addingEvent ? m.dayView.close : m.dayView.addAppointment}</button>
          </div>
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

        {/* Overlap warnings (amber-ochre, non-blocking) */}
        <OverlapWarning timed={contents.schedule} />

        {/* Timeline — leave rows, start rows, and gaps sorted independently by real moment */}
        <section>
          {rows.length === 0 ? (
            <EmptyState label={m.common.emptyTimed(isToday)} />
          ) : (
            <ol className="overflow-clip rounded-xl border border-line bg-surface">
              {rows.map((row) => {
                if (row.kind === "gap") {
                  return (
                    <li
                      key={row.key}
                      className="grid grid-cols-[56px_minmax(0,1fr)] items-center border-b border-dashed border-line bg-bg/50 px-3 py-2 text-quiet min-[960px]:py-1.5"
                    >
                      <span className="text-sm font-medium tabular-nums">{formatTime(row.gap.start, locale)}</span>
                      <span className="pl-3 text-sm font-medium">
                        {locale === "en" ? (
                          <>
                            <span className="sr-only">{m.dayView.freeTime(formatDuration(row.gap.minutes, locale))}</span>
                            <span aria-hidden="true">{m.dayView.freeTime(formatDuration(row.gap.minutes, locale))}</span>
                          </>
                        ) : (
                          m.dayView.freeTime(formatDuration(row.gap.minutes, locale))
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
                      className={`grid grid-cols-[56px_minmax(0,1fr)] items-start border-b border-dashed px-3 py-2 min-[960px]:hidden ${
                        hasOverlap ? "border-warn-line bg-warn-bg text-warn-ink" : "border-line bg-surface-2 text-ink"
                      }`}
                    >
                      <div className="text-sm font-semibold leading-snug tabular-nums">
                        {item.leaveTime && formatTime(item.leaveTime, locale)}
                        <span className="block text-xs font-normal text-muted">
                          {item.leavesPreviousDay ? m.dayView.previousDayLabel : formatDuration(item.travelMinutes, locale)}
                        </span>
                      </div>
                      <div className="min-w-0 pl-3 text-sm">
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

        </div>
        <div id="day-panel-tasks" role="tabpanel" aria-labelledby="day-tab-tasks" tabIndex={0} className={`${panelClass("tasks")} space-y-5`}>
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

        {isToday && hasOpenReview && <Link href="/review" className="inline-flex min-h-11 items-center text-sm font-medium text-accent">{m.dayView.pendingReview}</Link>}
        </div>
        <div id="day-panel-done" role="tabpanel" aria-labelledby="day-tab-done" tabIndex={0} className={panelClass("done")}>
          <TaskList title={m.dayTabs.completed} tasks={contents.done} today={data.today} empty={m.dayTabs.emptyDone} />
        </div>
        </div>
      </div>
    </div>
  );
}
