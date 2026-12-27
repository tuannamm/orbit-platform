"use client";

import { EmptyState } from "@/components/empty-state";
import { clock as videoClock } from "@/lib/course";

import { useLocale, useMessages } from "@/lib/i18n/provider";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { calendarTasks, cancelOccurrence, restoreOccurrence, setTaskDone } from "@/app/actions";
import { CalendarAdd } from "./calendar-add";
import { EventForm } from "@/components/event-form";
import { SwipeRow } from "@/components/swipe-row";
import { ProjectLabel } from "./project-label";
import { useProjectChoices } from "./project-store";
import { RepeatMark } from "./repeat-mark";
import { ChecklistMark } from "./checklist";
import { TaskFilesMark } from "./task-files";
import { TaskEditorForm } from "@/components/task-item";
import { useUndo } from "@/components/undo-toast";
import { eventDraftKey, taskDraftKey, useDraftStore } from "@/components/draft-store";
import { layoutCalendarItems } from "@/lib/calendar-layout";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { addDaysIso, buildMonthGrid, isValidIsoDate, parseIsoDate, shiftMonthKey } from "@/lib/ui-dates";
import type { CalendarItem as Item } from "@/lib/calendar";
import type { Category } from "@/lib/categories";

import "@/app/(app)/calendar/calendar.css";

import {
  calendarHeading,
  formatCalendarDayHeading,
  formatDuration,
  formatFullDateAria,
  formatHours,
  formatTime,
} from "@/lib/i18n/format";

type Editor = { item: Item } | { date: string; time?: string };
const HOUR = 64;
const weekStart = (date: string) => addDaysIso(date, -((parseIsoDate(date).dayOfWeek + 6) % 7));

function AgendaCheckbox({ item }: { item: Item }) {
  const m = useMessages();
  const { notify } = useUndo();
  const [pending, startTransition] = useTransition();
  const [checked, setChecked] = useOptimistic(item.done);

  function toggle() {
    startTransition(async () => {
      setChecked(!item.done);
      const result = await callTaskAction(() => setTaskDone(item.id, !item.done), ACTION_ERROR.update);
      if (!result.ok) notify(result.error, undefined, { unauthenticated: result.code === "unauthenticated" });
      else if (result.reminderWarning) notify(m.actionAlert.reminderWarning);
    });
  }

  return <label className="absolute left-3 top-0 flex h-11 w-[46px] cursor-pointer items-center justify-center">
    <input type="checkbox" className="size-5 accent-accent" aria-label={m.taskItem.doneLabel(item.title)}
      checked={checked} disabled={pending} onChange={toggle} />
  </label>;
}

function CalendarDialog({ editor, today, close }: { editor: Editor; today: string; close: () => void }) {
  const m = useMessages();
  const locale = useLocale();
  const [appointment, setAppointment] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const { registerMounted } = useDraftStore();
  const item = "item" in editor ? editor.item : null;
  const key = item ? (item.kind === "task" ? taskDraftKey(item.id) : eventDraftKey(item.id)) : null;
  const [rows, setRows] = useState<Awaited<ReturnType<typeof calendarTasks>>>();
  useEffect(() => {
    if (item) return;
    let stale = false;
    calendarTasks().catch(() => null).then(result => {
      if (!stale) setRows(result);
    });
    return () => { stale = true; };
  }, [item]);
  const waiting = !item && rows === undefined;
  useEffect(() => {
    if (!waiting) dialog.current?.showModal();
  }, [waiting]);
  useEffect(() => key ? registerMounted(key) : undefined, [key, registerMounted]);
  if (waiting) return <div role="status" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 bg-accent motion-safe:animate-pulse">
    <span className="sr-only">{m.AppProjectsLoading.loading}</span>
  </div>;
  const adding = "date" in editor && !appointment;
  const heading = adding ? m.calendarView.add + " · " + formatCalendarDayHeading(editor.date, today, locale) + (editor.time ? " · " + formatTime(editor.time, locale) : "")
    : item?.kind === "task" ? m.calendarView.editTask : item ? m.calendarView.editAppointment : m.calendarView.addAppointment;
  return <dialog ref={dialog} aria-label={heading} onCancel={event => {
    event.preventDefault();
    const cancel = event.currentTarget.querySelector<HTMLButtonElement>("[data-close-task]");
    if (cancel) cancel.click();
    else close();
  }} className="m-auto max-h-[90dvh] w-[min(95vw,720px)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50">
    <h2 className="px-4 pt-4 text-lg font-semibold">{heading}</h2>
    {item?.kind === "task" ? <TaskEditorForm task={item.task} today={today} onSaved={close} onDeleted={close} onCancel={close} /> : item?.kind === "event" ? <EventForm event={item.event} initialDate={item.date} today={today} onDone={close} onCancel={close} /> : adding ? <CalendarAdd rows={rows ?? null} date={editor.date} time={editor.time} today={today} close={close} appointment={() => setAppointment(true)} /> : "date" in editor ? <EventForm initialDate={editor.date} initialStartTime={editor.time ?? "09:00"} today={today} onDone={close} onCancel={close} /> : null}
  </dialog>;
}

/** Not a native modal: undo toasts must stay visible and usable above the list. */
function DayListPanel({ label, close, children }: { label: string; close: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);
  return <div className="fixed inset-0 z-[45] flex items-center justify-center bg-black/50 p-3" onClick={event => { if (event.target === event.currentTarget) close(); }}
    onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented) close(); }}>
    <div ref={panel} role="dialog" aria-label={label} tabIndex={-1} className="max-h-[80dvh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-xl border border-line bg-bg px-3 pb-3 outline-none [&>.calendar-agenda-head]:sticky [&>.calendar-agenda-head]:top-0 [&>.calendar-agenda-head]:z-20 [&>.calendar-agenda-head]:bg-bg [&>.calendar-agenda-head]:py-3">{children}</div>
  </div>;
}

export function CalendarView({ items, categories, date, today, view, nowMinutes }: { items: Item[]; categories: Category[]; date: string; today: string; view: "week" | "month"; nowMinutes: number }) {
  const m = useMessages();
  const projects = useProjectChoices();
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { notify } = useUndo();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [listDay, setListDay] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const rawDate = searchParams.get("date");
  const selectedDate = isValidIsoDate(rawDate) ? rawDate : date;
  const [clock, setClock] = useState(nowMinutes);
  const [selectedHalf, setSelectedHalf] = useState(18);
  const scroll = useRef<HTMLDivElement>(null);
  const lastScrollKey = useRef<string | null>(null);
  const screen = useRef<HTMLElement>(null);
  const monthGrid = useRef<HTMLDivElement>(null);
  const pendingFocusDate = useRef<string | null>(null);
  const [monthLimit, setMonthLimit] = useState(3);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const monday = weekStart(date);
  const days = Array.from({ length: mobile ? 3 : 7 }, (_, i) => addDaysIso(mobile ? date : monday, i));
  const color = (item: Item) => categories.find((c) => c.id === item.categoryId);
  const itemStyle = (item: Item) => {
    const category = color(item);
    return { "--item-color": category ? `var(--cat-${category.color})` : "var(--accent)", "--item-soft": category ? `var(--cat-${category.color}-soft)` : "var(--surface-2)" } as React.CSSProperties;
  };
  const itemLabel = (item: Item) => {
    const items = item.kind === "task" && Array.isArray(item.task.checklist) ? item.task.checklist : [];
    const done = items.reduce((count, entry) => count + (entry.done ? 1 : 0), 0);
    return [
      m.common.calendarItem(item.title, item.startTime, item.endTime, item.endsNextDay, item.leaveTime, item.leavesPreviousDay, item.done, color(item)?.name ?? null),
      item.kind === "task" && item.task.repeatsWeekly ? m.series.repeatsWeekly : null,
      items.length > 0 ? m.checklist.progressLabel(done, items.length) : null,
      item.kind === "task" && item.task.projectName ? `${projects.find(project => project.id === item.task.projectId)?.course ? m.projects.course : m.projects.regular}: ${item.task.projectName}` : null,
    ].filter(Boolean).join(", ");
  };
  function navigate(nextDate: string, nextView = view) {
    setEditor(null);
    router.push(`/calendar?view=${nextView}&date=${nextDate}`);
  }
  function selectDay(nextDate: string) {
    setEditor(null);
    window.history.replaceState(null, "", `/calendar?view=month&date=${nextDate}`);
  }
  function shift(n: number) {
    if (view === "month") {
      const targetMonth = shiftMonthKey(date.slice(0, 7), n);
      navigate(targetMonth === today.slice(0, 7) ? today : `${targetMonth}-01`);
    } else {
      navigate(addDaysIso(date, n * (mobile ? 3 : 7)));
    }
  }
  async function handleCancelOccurrence(item: Item) {
    const result = await callTaskAction(() => cancelOccurrence(item.id, item.date), ACTION_ERROR.save);
    if (!result.ok) { notify(result.error, undefined, { unauthenticated: result.code === "unauthenticated" }); return; }
    router.refresh();
    notify(m.calendarView.occurrenceCanceled(item.title), async () => {
      const restored = await callTaskAction(() => restoreOccurrence(item.id, item.date), ACTION_ERROR.save);
      if (restored.ok) router.refresh();
      else notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
    });
  }
  function itemMeta(item: Item) {
    const parts: string[] = [];
    const travel = item.kind === "task" ? item.task.travelMinutes : item.event.travelMinutes;
    const category = color(item);
    if (item.endsNextDay && item.endTime) parts.push(m.common.endsAt(item.endTime, true));
    if (item.durationMinutes) parts.push(item.kind === "task" ? (item.task.videoSeconds ? videoClock(item.task.videoSeconds) : formatHours(item.durationMinutes, locale)) : formatDuration(item.durationMinutes, locale));
    else if (item.kind === "task") parts.push(m.estimate.missing);
    if (travel > 0) parts.push(m.calendarView.travelDuration(formatDuration(travel, locale)));
    if (item.location) parts.push(item.location);
    if (item.repeatsWeekly) parts.push(m.dayView.repeatsWeekly);
    if (category) parts.push(category.name);
    return parts.join(" · ");
  }

  useEffect(() => { const update = () => { const parts = formatTime(new Date(), locale).split(":").map(Number); setClock(parts[0] * 60 + parts[1]); }; const timer = window.setInterval(update, 60000); return () => window.clearInterval(timer); }, [locale]);
  useEffect(() => {
    const phoneQuery = window.matchMedia("(max-width: 959px)");
    const update = () => setMobile(phoneQuery.matches);
    update();
    phoneQuery.addEventListener("change", update);
    return () => phoneQuery.removeEventListener("change", update);
  }, []);
  const month = buildMonthGrid(date.slice(0, 7), today);
  const monthStart = month[0].iso;
  const monthEnd = month[41].iso;

  useEffect(() => {
    if (view !== "month") return;
    if (selectedDate < monthStart || selectedDate > monthEnd) {
      router.replace(`/calendar?view=month&date=${selectedDate}`);
    }
  }, [view, selectedDate, monthStart, monthEnd, router]);
  useEffect(() => {
    if (view !== "week") lastScrollKey.current = null;
  }, [view]);
  useEffect(() => {
    if (pendingFocusDate.current !== selectedDate) return;
    pendingFocusDate.current = null;
    monthGrid.current?.querySelector<HTMLButtonElement>(`button[data-day="${selectedDate}"]`)?.focus();
  }, [selectedDate]);
  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    if (mobile && view === "month") {
      element.style.height = "";
      return;
    }
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const resize = () => {
      const bottomNav = document.querySelector('nav[data-bottom-nav]');
      const bottom = bottomNav && getComputedStyle(bottomNav).display !== "none" ? bottomNav.getBoundingClientRect().height : 0;
      const scale = element.getBoundingClientRect().width / element.offsetWidth || 1;
      element.style.height = `${Math.max(120, (window.innerHeight - element.getBoundingClientRect().top - bottom - 12) / scale)}px`;
      if (monthGrid.current) {
        const row = monthGrid.current.clientHeight / 6;
        setMonthLimit(Math.max(0, Math.min(20, Math.floor((row - 34 - 20) / 22))));
      }
      if (view === "week" && scroll.current && scroll.current.clientHeight > 0) {
        const key = `${date}:${mobile}`;
        if (lastScrollKey.current !== key) {
          lastScrollKey.current = key;
          const first = items.filter((item) => item.startTime && days.includes(item.date)).map((item) => Number(item.startTime!.slice(0, 2)) * 60 + Number(item.startTime!.slice(3, 5)));
          const target = days.includes(today) ? nowMinutes : first.length ? Math.min(...first) : 8 * 60;
          scroll.current.scrollTop = Math.max(0, (target / 60 - 1) * HOUR);
        }
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    if (element.parentElement?.parentElement) observer.observe(element.parentElement.parentElement);
    window.addEventListener("resize", resize);
    resize();
    return () => { observer.disconnect(); window.removeEventListener("resize", resize); document.body.style.overflow = previous; };
  }, [view, mobile, date]); // eslint-disable-line react-hooks/exhaustive-deps
  const entriesOf = (day: string) => items
    .filter((item) => item.date === day)
    .sort((a, b) => {
      const aTimed = a.startTime !== null;
      const bTimed = b.startTime !== null;
      if (aTimed && bTimed) return a.startTime!.localeCompare(b.startTime!) || a.id.localeCompare(b.id);
      if (aTimed !== bTimed) return aTimed ? -1 : 1;
      if (a.done !== b.done) return a.done ? 1 : -1;
      return a.id.localeCompare(b.id);
    });
  const touchHandlers = {
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      touch.current = { x: t.clientX, y: t.clientY };
      moved.current = false;
    },
    onTouchMove: (e: React.TouchEvent) => {
      if (touch.current && (Math.abs(e.touches[0].clientX - touch.current.x) > 10 || Math.abs(e.touches[0].clientY - touch.current.y) > 10)) {
        moved.current = true;
      }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (!touch.current) return;
      const dx = e.changedTouches[0].clientX - touch.current.x;
      const dy = e.changedTouches[0].clientY - touch.current.y;
      touch.current = null;
      if (mobile && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1);
    },
  };
  function handleDayKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, iso: string) {
    const dow = parseIsoDate(iso).dayOfWeek;
    const mondayOffset = (dow + 6) % 7;
    let delta: number | null = null;
    if (e.key === "ArrowLeft") delta = -1;
    else if (e.key === "ArrowRight") delta = 1;
    else if (e.key === "ArrowUp") delta = -7;
    else if (e.key === "ArrowDown") delta = 7;
    else if (e.key === "Home") delta = -mondayOffset;
    else if (e.key === "End") delta = 6 - mondayOffset;
    if (delta === null) return;
    e.preventDefault();
    const nextIso = addDaysIso(iso, delta);
    if (mobile) {
      pendingFocusDate.current = nextIso;
      if (nextIso >= month[0].iso && nextIso <= month[41].iso) selectDay(nextIso);
      else navigate(nextIso, "month");
    } else {
      monthGrid.current?.querySelector<HTMLButtonElement>(`button[data-day="${nextIso}"]`)?.focus();
    }
  }

  function agenda(day: string, close?: () => void) {
    const entries = entriesOf(day);
    return <>
      <div className="calendar-agenda-head">
        <div className="calendar-agenda-meta-head">
          <h3 className="calendar-agenda-title" aria-live="polite">{formatCalendarDayHeading(day, today, locale)}</h3>
          <div className="calendar-agenda-sub">
            <span className="calendar-agenda-count">{m.common.items(entries.length)}</span>
            <Link href={`/?date=${day}`} prefetch={false} className="calendar-agenda-link">{m.calendarView.openInToday} →</Link>
          </div>
        </div>
        <button type="button" className="calendar-agenda-add" aria-label={m.calendarView.add} onClick={() => setEditor({ date: day })}><svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        {close && <button type="button" className="calendar-icon" style={{ width: 44 }} aria-label={m.taskItem.close} onClick={close}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></button>}
      </div>
      {entries.length === 0 ? (
        <EmptyState label={m.calendarView.emptyDay} />
      ) : (
        <ul className="calendar-agenda-list">
          {entries.map((item) => {
            const meta = itemMeta(item);
            const checkable = view === "month" && item.kind === "task";
            return (
              <SwipeRow
                task={item.kind === "task" ? item.task : undefined}
                key={`${item.kind}:${item.id}`}
                id={item.id}
                title={item.title}
                kind={item.kind}
                weekly={item.repeatsWeekly}
                onCancelOccurrence={() => void handleCancelOccurrence(item)}
                className="calendar-agenda-item"
              >
                {checkable && <AgendaCheckbox item={item} />}
                <button
                  type="button"
                  className="calendar-agenda-row"
                  style={itemStyle(item)}
                  aria-label={itemLabel(item)}
                  onClick={() => setEditor({ item })}
                >
                  <time className={`calendar-agenda-time ${checkable && item.startTime ? "mt-8" : ""}`}>{item.startTime || (checkable ? "" : "—")}</time>
                  <span className={`calendar-agenda-bar ${item.done ? "is-done" : ""}`} aria-hidden="true" />
                  <span className="calendar-agenda-body">
                    <span className={`calendar-agenda-item-title ${item.done ? "is-done" : ""}`}>{item.title}</span>
                    {item.kind === "task" && <ProjectLabel projectId={item.task.projectId} name={item.task.projectName} />}
                    {(meta || (item.kind === "task" && (item.task.repeatsWeekly || (item.task.checklist?.length ?? 0) > 0 || (item.task.fileCount ?? 0) > 0))) && (
                      <span className="calendar-agenda-item-meta flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {item.kind === "task" && item.task.repeatsWeekly && <RepeatMark />}
                        {item.kind === "task" && <ChecklistMark items={item.task.checklist} />}
                        {item.kind === "task" && <TaskFilesMark count={item.task.fileCount} />}
                        {meta && <span>{meta}</span>}
                      </span>
                    )}
                  </span>
                </button>
              </SwipeRow>
            );
          })}
        </ul>
      )}
    </>;
  }

  const headingFrom = view === "month" ? date : days[0];
  const headingTo = days[days.length - 1];
  const fullHeading = calendarHeading(headingFrom, headingTo, today, view, locale, false);
  const shortHeading = calendarHeading(headingFrom, headingTo, today, view, locale, true);

  return <section ref={screen} onKeyDown={event => { if (event.key === "Escape" && !screen.current?.querySelector("dialog[open]")) setEditor(null); }} aria-label={m.calendarView.title} className={`calendar-screen ${view === "month" ? "is-month" : "is-week"}`}>
    <header className="calendar-toolbar">
      <h1 className="sr-only">{m.calendarView.title}</h1>
      <h2 className="calendar-heading">
        <span className="calendar-heading-full">{fullHeading}</span>
        <span className="calendar-heading-short">{shortHeading}</span>
      </h2>
      {view === "month" && <Link href={`/?date=${selectedDate}`} prefetch={false} className="hidden min-h-11 items-center text-sm font-medium text-accent min-[960px]:inline-flex">
        {m.calendarView.openInToday} →
      </Link>}
      <button type="button" className="calendar-icon" aria-label={view === "week" ? m.calendarView.previousRange : m.calendarView.previousMonth} onClick={() => shift(-1)}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg></button>
      <button type="button" className="calendar-icon" aria-label={view === "week" ? m.calendarView.nextRange : m.calendarView.nextMonth} onClick={() => shift(1)}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg></button>
      <button type="button" className="calendar-today" onClick={() => navigate(today)}><span className="calendar-today-pill">{m.calendarView.today}</span></button>
      <div className="calendar-switch" role="group" aria-label={m.calendarView.viewLabel}>
        {(["week", "month"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => navigate(selectedDate, v)}><span className="calendar-switch-pill">{v === "week" ? m.calendarView.week : m.calendarView.month}</span></button>)}
      </div>
      <button type="button" className="calendar-icon calendar-add" aria-label={m.calendarView.add} onClick={() => setEditor({ date: selectedDate })}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
    </header>
    {items.length === 0 && <p className="sr-only">{m.calendarView.empty}</p>}
    <span className="sr-only" aria-live="polite">{m.calendarView.selectedTime(`${String(Math.floor(selectedHalf / 2)).padStart(2, "0")}:${selectedHalf % 2 ? "30" : "00"}`)}</span>
    {view === "month" ? <>
      <div className="calendar-month calendar-frame" {...touchHandlers}>
        <div className="grid grid-cols-7 border-b border-line">{m.dates.pickerWeekdays.map((d, i) => <div key={d} className={`py-2 text-center text-xs font-semibold ${i === 6 ? "text-sunday" : "text-muted"}`}>{d}</div>)}</div>
        <div ref={monthGrid} className="calendar-month-grid">{month.map((cell) => {
          const entries = items.filter((item) => item.date === cell.iso);
          const isSelected = cell.iso === selectedDate;
          const label = mobile
            ? formatFullDateAria(cell.iso, today, entries.length, undefined, locale)
            : `${formatFullDateAria(cell.iso, today, entries.length, undefined, locale)}${entries.length ? `. ${entries.map(itemLabel).join("; ")}` : ""}`;
          return <button type="button" key={cell.iso} data-day={cell.iso} aria-pressed={isSelected} aria-current={cell.isToday ? "date" : undefined} onKeyDown={(e) => handleDayKeyDown(e, cell.iso)} onClick={() => selectDay(cell.iso)} aria-label={label} className={`calendar-day ${cell.inMonth ? "" : "calendar-other-month"} ${cell.isToday ? "is-today" : ""}`}>
            <span className={`calendar-date ${!cell.isToday && cell.isSunday ? "text-sunday" : ""}`}>{cell.day}</span>
            <span className="calendar-dots" aria-hidden="true">{entries.slice(0, 3).map((item) => <span key={`${item.kind}:${item.id}`} className={`calendar-dot ${item.done ? "is-done" : ""}`} style={itemStyle(item)} />)}{entries.length > 3 && <span className="calendar-dot-more">{m.calendarView.moreCount(entries.length - 3)}</span>}</span>
            <span className="calendar-month-entries" aria-hidden="true">{entries.slice(0, monthLimit).map((item) => <span key={`${item.kind}:${item.id}`} className={`calendar-month-item ${item.startTime ? "is-timed" : "is-untimed"} ${item.done ? "is-done" : ""}`} style={itemStyle(item)}><span className="calendar-month-time">{item.startTime || "—"}</span><span className="calendar-month-title">{item.title}</span></span>)}{entries.length > monthLimit && <span className="calendar-more">+{m.common.items(entries.length - monthLimit)}</span>}</span>
          </button>;
        })}</div>
      </div>
      <section className="calendar-agenda" aria-label={m.calendarView.dayAgendaLabel(formatCalendarDayHeading(selectedDate, today, locale))}>
        {agenda(selectedDate)}
      </section>
    </> : <div className="calendar-frame calendar-week" {...touchHandlers}>
      <div className="grid shrink-0 border-b border-line" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` }}><div />{days.map((day) => { const d = parseIsoDate(day); return <button type="button" key={day} aria-label={m.calendarView.add + " · " + formatCalendarDayHeading(day, today, locale)} onClick={() => setEditor({ date: day })} className={`relative cursor-pointer border-l border-line p-2 text-center text-sm hover:bg-surface-2 ${d.dayOfWeek === 0 ? "text-sunday" : ""}`}><span className="block text-xs">{m.dates.weekdaysShort[d.dayOfWeek]}</span><span className={`inline-flex size-8 items-center justify-center rounded-full ${day === today ? "bg-accent font-semibold text-on-accent" : ""}`}>{d.day}</span><span aria-hidden="true" className="absolute right-2 top-1/2 text-lg text-accent">+</span></button>; })}</div>
      <div className="calendar-all-day grid border-b border-line" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` }}><span className="p-1 text-xs text-muted">{m.calendarView.allDay}</span>{days.map((day) => {
        const entries = items.filter((item) => item.date === day && !item.startTime);
        return <button key={day} type="button" onClick={() => setListDay(day)} aria-label={[m.calendarView.allDay, m.calendarView.dayAgendaLabel(formatCalendarDayHeading(day, today, locale)), ...entries.map(itemLabel)].join(". ")}
          className="flex min-h-11 min-w-0 cursor-pointer flex-col justify-start border-l border-line p-1 text-left hover:bg-surface-2">
          {entries.map((item) => <span key={item.id} style={itemStyle(item)} className={`calendar-untimed block min-h-8 w-full shrink-0 truncate rounded px-1 leading-8 ${item.done ? "is-done" : ""}`}>{item.title}{item.done ? ` ${m.calendarView.done}` : ""}</span>)}
        </button>;
      })}</div>
      <div ref={scroll} className="calendar-hours"><div className="grid" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` }}><div className="relative" style={{ height: HOUR * 24 }}>{Array.from({ length: 24 }, (_, h) => <span key={h} className="absolute right-1 text-xs text-muted tabular-nums" style={{ top: h * HOUR }}>{String(h).padStart(2, "0")}:00</span>)}</div>{days.map((day) => <div key={day} tabIndex={0} role="group" onFocus={(e) => { if (e.target !== e.currentTarget) return; const viewport = scroll.current; if (viewport) { const y = selectedHalf * HOUR / 2; if (y < viewport.scrollTop || y + HOUR / 2 > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = Math.max(0, y - HOUR); } }} aria-label={m.calendarView.selectedSlot(formatFullDateAria(day, today, undefined, undefined, locale), String(Math.floor(selectedHalf / 2)).padStart(2, "0"), selectedHalf % 2 ? "30" : "00")} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const next = Math.max(0, Math.min(47, selectedHalf + (e.key === "ArrowDown" ? 1 : -1))); setSelectedHalf(next); const viewport = scroll.current; if (viewport) { const y = next * HOUR / 2; if (y < viewport.scrollTop) viewport.scrollTop = y; else if (y + HOUR / 2 > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = y + HOUR / 2 - viewport.clientHeight; } } else if (e.key === "Enter") { e.preventDefault(); setEditor({ date: day, time: `${String(Math.floor(selectedHalf / 2)).padStart(2, "0")}:${selectedHalf % 2 ? "30" : "00"}` }); } }} className="group relative border-l border-line" style={{ height: HOUR * 24 }}><div aria-hidden="true" className="pointer-events-none absolute left-0 z-20 hidden w-full border-2 border-accent group-focus:block" style={{ top: selectedHalf * HOUR / 2, height: HOUR / 2 }} />{Array.from({ length: 48 }, (_, half) => <button key={half} type="button" tabIndex={-1} aria-label={m.calendarView.addAt(formatFullDateAria(day, today, undefined, undefined, locale), String(Math.floor(half / 2)).padStart(2, "0"), half % 2 ? "30" : "00")} className={`absolute left-0 w-full hover:bg-surface-2 ${half % 2 === 0 ? "border-t border-line" : ""}`} style={{ top: half * HOUR / 2, height: HOUR / 2 }} onClick={() => { if (!moved.current) setEditor({ date: day, time: `${String(Math.floor(half / 2)).padStart(2, "0")}:${half % 2 ? "30" : "00"}` }); moved.current = false; }} />)}{layoutCalendarItems(items, day).map(({ item, start, end, travelEnd, lane, lanes }) => {
        const travelHeight = (travelEnd - start) / 60 * HOUR;
        const appointmentHeight = (end - travelEnd) / 60 * HOUR;
        return <button key={`${item.kind}:${item.id}`} type="button" onClick={() => setEditor({ item })} aria-label={itemLabel(item)} className={`calendar-block ${item.done ? "is-done" : ""}`} style={{ ...itemStyle(item), top: start / 60 * HOUR, height: Math.max(18, (end - start) / 60 * HOUR), left: `${lane / lanes * 100}%`, width: `${100 / lanes}%` }}>
          {travelHeight > 0 && <span className="calendar-travel" style={{ height: travelHeight }}>{travelHeight >= 16 && <span>{m.calendarView.leave(item.leaveTime!)}</span>}</span>}
          {appointmentHeight > 0 && <span className={`calendar-appointment ${appointmentHeight <= 36 ? "is-short" : ""}`} style={{ top: travelHeight }}><span className="calendar-start">{item.startTime}</span><span className="calendar-block-title">{item.title}{item.done ? ` ${m.calendarView.done}` : ""}</span></span>}
        </button>;
      })}{day === today && <div aria-label={m.calendarView.currentTime} className="pointer-events-none absolute z-20 w-full border-t-2 border-danger" style={{ top: clock / 60 * HOUR }} />}</div>)}</div></div>
    </div>}
    {listDay && <DayListPanel label={m.calendarView.dayAgendaLabel(formatCalendarDayHeading(listDay, today, locale))} close={() => setListDay(null)}>{agenda(listDay, () => setListDay(null))}</DayListPanel>}
    {editor && <CalendarDialog editor={editor} today={today} close={() => { setEditor(null); router.refresh(); }} />}
  </section>;
}
