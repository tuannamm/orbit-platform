"use client";

import { useLocale, useMessages } from "@/lib/i18n/provider";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { EventForm } from "@/components/event-form";
import { TaskEditorForm } from "@/components/task-item";
import { eventDraftKey, taskDraftKey, useDraftStore } from "@/components/draft-store";
import { layoutCalendarItems } from "@/lib/calendar-layout";
import { addDaysIso, buildMonthGrid, parseIsoDate, shiftMonthKey } from "@/lib/ui-dates";
import type { CalendarItem as Item } from "@/lib/calendar";
import type { Category } from "@/lib/categories";

import "@/app/(app)/calendar/calendar.css";

import { calendarHeading, formatFullDateAria, formatTime } from "@/lib/i18n/format";

type Editor = { item: Item } | { date: string; time: string };
const HOUR = 64;
const weekStart = (date: string) => addDaysIso(date, -((parseIsoDate(date).dayOfWeek + 6) % 7));

function CalendarDialog({ editor, today, close }: { editor: Editor; today: string; close: () => void }) {
  const m = useMessages();
  const dialog = useRef<HTMLDialogElement>(null);
  const { registerMounted } = useDraftStore();
  const item = "item" in editor ? editor.item : null;
  const key = item ? (item.kind === "task" ? taskDraftKey(item.id) : eventDraftKey(item.id)) : null;
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => key ? registerMounted(key) : undefined, [key, registerMounted]);
  return <dialog ref={dialog} aria-label={item?.kind === "task" ? m.calendarView.editTask : item ? m.calendarView.editAppointment : m.calendarView.addAppointment} onCancel={(e) => { e.preventDefault(); close(); }} className="m-auto max-h-[90dvh] w-[min(95vw,720px)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50">
    <h2 className="px-4 pt-4 text-lg font-semibold">{item?.kind === "task" ? m.calendarView.editTask : item ? m.calendarView.editAppointment : m.calendarView.addAppointment}</h2>
    {item?.kind === "task" ? <TaskEditorForm task={item.task} today={today} onSaved={close} onDeleted={close} onCancel={close} /> : item?.kind === "event" ? <EventForm event={item.event} initialDate={item.date} today={today} onDone={close} onCancel={close} /> : "date" in editor ? <EventForm initialDate={editor.date} initialStartTime={editor.time} today={today} onDone={close} onCancel={close} /> : null}
  </dialog>;
}

export function CalendarView({ items, categories, date, today, view, nowMinutes }: { items: Item[]; categories: Category[]; date: string; today: string; view: "week" | "month"; nowMinutes: number }) {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [mobile, setMobile] = useState(false);
  const [clock, setClock] = useState(nowMinutes);
  const [selectedHalf, setSelectedHalf] = useState(18);
  const scroll = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLElement>(null);
  const monthGrid = useRef<HTMLDivElement>(null);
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
  const itemLabel = (item: Item) => m.common.calendarItem(item.title, item.startTime, item.endTime, item.endsNextDay, item.leaveTime, item.leavesPreviousDay, item.done, color(item)?.name ?? null);
  function navigate(nextDate: string, nextView = view) { router.push(`/calendar?view=${nextView}&date=${nextDate}`); }
  function shift(n: number) { navigate(view === "month" ? `${shiftMonthKey(date.slice(0, 7), n)}-01` : addDaysIso(date, n * (mobile ? 3 : 7))); }
  useEffect(() => { const update = () => { const parts = formatTime(new Date(), locale).split(":").map(Number); setClock(parts[0] * 60 + parts[1]); }; const timer = window.setInterval(update, 60000); return () => window.clearInterval(timer); }, [locale]);
  useEffect(() => { const query = window.matchMedia("(max-width: 767px)"); const update = () => setMobile(query.matches); update(); query.addEventListener("change", update); return () => query.removeEventListener("change", update); }, []);
  useEffect(() => { if (view !== "week" || !scroll.current) return; const first = items.filter((item) => item.startTime && days.includes(item.date)).map((item) => Number(item.startTime!.slice(0, 2)) * 60 + Number(item.startTime!.slice(3, 5))); const target = days.includes(today) ? nowMinutes : first.length ? Math.min(...first) : 8 * 60; scroll.current.scrollTop = Math.max(0, (target / 60 - 1) * HOUR); }, [date, view, mobile]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = screen.current;
    if (!element) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const resize = () => {
      const bottomNav = document.querySelector('nav[data-bottom-nav]');
      const bottom = bottomNav && getComputedStyle(bottomNav).display !== "none" ? bottomNav.getBoundingClientRect().height : 0;
      const scale = element.getBoundingClientRect().width / element.offsetWidth || 1;
      element.style.height = `${Math.max(120, (window.innerHeight - element.getBoundingClientRect().top - bottom - 12) / scale)}px`;
      if (monthGrid.current) {
        const row = monthGrid.current.clientHeight / 6;
        setMonthLimit(Math.max(0, Math.min(mobile ? 3 : 20, Math.floor((row - (mobile ? 28 : 34) - (mobile ? 12 : 16)) / (mobile ? 13 : 17)))));
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    if (element.parentElement?.parentElement) observer.observe(element.parentElement.parentElement);
    window.addEventListener("resize", resize);
    resize();
    return () => { observer.disconnect(); window.removeEventListener("resize", resize); document.body.style.overflow = previous; };
  }, [view, mobile]);
  const month = buildMonthGrid(date.slice(0, 7), today);
  return <section ref={screen} aria-label={m.calendarView.title} className="calendar-screen">
    <header className="calendar-toolbar">
      <h1 className="sr-only">{m.calendarView.title}</h1>
      <h2 className="calendar-heading">{calendarHeading(view === "month" ? date : days[0], days[days.length - 1], today, view, locale)}</h2>
      <div className="calendar-switch" aria-label={m.calendarView.viewLabel}>
        {(["week", "month"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => navigate(date, v)}>{v === "week" ? m.calendarView.week : m.calendarView.month}</button>)}
      </div>
      <div className="calendar-navigation">
        <button type="button" className="button" onClick={() => navigate(today)}>{m.calendarView.today}</button>
        <button type="button" className="calendar-icon" aria-label={view === "week" ? m.calendarView.previousRange : m.calendarView.previousMonth} onClick={() => shift(-1)}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg></button>
        <button type="button" className="calendar-icon" aria-label={view === "week" ? m.calendarView.nextRange : m.calendarView.nextMonth} onClick={() => shift(1)}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg></button>
        <button type="button" className="calendar-icon calendar-add" aria-label={m.calendarView.addAppointment} onClick={() => setEditor({ date, time: "09:00" })}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
      </div>
    </header>
    {items.length === 0 && <p className="mb-2 text-sm text-muted">{m.calendarView.empty}</p>}
    <span className="sr-only" aria-live="polite">{m.calendarView.selectedTime(`${String(Math.floor(selectedHalf / 2)).padStart(2, "0")}:${selectedHalf % 2 ? "30" : "00"}`)}</span>
    {view === "month" ? <div className="calendar-month calendar-frame">
      <div className="grid grid-cols-7 border-b border-line">{m.dates.pickerWeekdays.map((d, i) => <div key={d} className={`py-2 text-center text-xs font-semibold ${i === 6 ? "text-sunday" : "text-muted"}`}>{d}</div>)}</div>
      <div ref={monthGrid} className="calendar-month-grid">{month.map((cell) => {
        const entries = items.filter((item) => item.date === cell.iso);
        return <button type="button" key={cell.iso} onClick={() => router.push(`/?date=${cell.iso}`)} aria-label={`${formatFullDateAria(cell.iso, today, entries.length, undefined, locale)}${entries.length ? `. ${entries.map(itemLabel).join("; ")}` : ""}`} className={`calendar-day ${cell.inMonth ? "" : "calendar-other-month"}`}>
          <span className={`calendar-date ${cell.isToday ? "bg-accent font-bold text-on-accent" : cell.isSunday ? "text-sunday" : ""}`}>{cell.day}</span>
          <span className="calendar-month-entries" aria-hidden="true">{entries.slice(0, monthLimit).map((item) => <span key={`${item.kind}:${item.id}`} className={`calendar-month-item ${item.startTime ? "is-timed" : "is-untimed"} ${item.done ? "is-done" : ""}`} style={itemStyle(item)}><span className="calendar-month-time">{item.startTime || "—"}</span><span className="calendar-month-title">{item.title}</span></span>)}{entries.length > monthLimit && <span className="calendar-more"><span className="md:hidden">+{entries.length - monthLimit}</span><span className="hidden md:inline">+{m.common.items(entries.length - monthLimit)}</span></span>}</span>
        </button>;
      })}</div>
    </div> : <div className="calendar-frame calendar-week" onTouchStart={(e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; moved.current = false; }} onTouchMove={(e) => { if (touch.current && (Math.abs(e.touches[0].clientX - touch.current.x) > 10 || Math.abs(e.touches[0].clientY - touch.current.y) > 10)) moved.current = true; }} onTouchEnd={(e) => { if (!touch.current) return; const dx = e.changedTouches[0].clientX - touch.current.x; const dy = e.changedTouches[0].clientY - touch.current.y; touch.current = null; if (mobile && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1); }}>
      <div className="grid shrink-0 border-b border-line" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` }}><div />{days.map((day) => { const d = parseIsoDate(day); return <div key={day} className={`border-l border-line p-2 text-center text-sm ${d.dayOfWeek === 0 ? "text-sunday" : ""}`}><span className="block text-xs">{m.dates.weekdaysShort[d.dayOfWeek]}</span><span className={`inline-flex size-8 items-center justify-center rounded-full ${day === today ? "bg-accent font-semibold text-on-accent" : ""}`}>{d.day}</span></div>; })}</div>
      <div className="calendar-all-day grid border-b border-line" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` }}><span className="p-1 text-xs text-muted">{m.calendarView.allDay}</span>{days.map((day) => <div key={day} className="min-w-0 border-l border-line p-1">{items.filter((item) => item.date === day && !item.startTime).map((item) => <button key={item.id} type="button" onClick={() => setEditor({ item })} aria-label={itemLabel(item)} style={itemStyle(item)} className={`calendar-untimed block min-h-8 w-full truncate rounded px-1 text-left text-xs ${item.done ? "is-done" : ""}`}>{item.title}{item.done ? ` ${m.calendarView.done}` : ""}</button>)}</div>)}</div>
      <div ref={scroll} className="calendar-hours"><div className="grid" style={{ gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` }}><div className="relative" style={{ height: HOUR * 24 }}>{Array.from({ length: 24 }, (_, h) => <span key={h} className="absolute right-1 text-xs text-muted tabular-nums" style={{ top: h * HOUR }}>{String(h).padStart(2, "0")}:00</span>)}</div>{days.map((day) => <div key={day} tabIndex={0} role="group" onFocus={(e) => { if (e.target !== e.currentTarget) return; const viewport = scroll.current; if (viewport) { const y = selectedHalf * HOUR / 2; if (y < viewport.scrollTop || y + HOUR / 2 > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = Math.max(0, y - HOUR); } }} aria-label={m.calendarView.selectedSlot(formatFullDateAria(day, today, undefined, undefined, locale), String(Math.floor(selectedHalf / 2)).padStart(2, "0"), selectedHalf % 2 ? "30" : "00")} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const next = Math.max(0, Math.min(47, selectedHalf + (e.key === "ArrowDown" ? 1 : -1))); setSelectedHalf(next); const viewport = scroll.current; if (viewport) { const y = next * HOUR / 2; if (y < viewport.scrollTop) viewport.scrollTop = y; else if (y + HOUR / 2 > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = y + HOUR / 2 - viewport.clientHeight; } } else if (e.key === "Enter") { e.preventDefault(); setEditor({ date: day, time: `${String(Math.floor(selectedHalf / 2)).padStart(2, "0")}:${selectedHalf % 2 ? "30" : "00"}` }); } }} className="group relative border-l border-line" style={{ height: HOUR * 24 }}><div aria-hidden="true" className="pointer-events-none absolute left-0 z-20 hidden w-full border-2 border-accent group-focus:block" style={{ top: selectedHalf * HOUR / 2, height: HOUR / 2 }} />{Array.from({ length: 48 }, (_, half) => <button key={half} type="button" tabIndex={-1} aria-label={m.calendarView.addAppointmentAt(formatFullDateAria(day, today, undefined, undefined, locale), String(Math.floor(half / 2)).padStart(2, "0"), half % 2 ? "30" : "00")} className={`absolute left-0 w-full hover:bg-surface-2 ${half % 2 === 0 ? "border-t border-line" : ""}`} style={{ top: half * HOUR / 2, height: HOUR / 2 }} onClick={() => { if (!moved.current) setEditor({ date: day, time: `${String(Math.floor(half / 2)).padStart(2, "0")}:${half % 2 ? "30" : "00"}` }); moved.current = false; }} />)}{layoutCalendarItems(items, day).map(({ item, start, end, travelEnd, lane, lanes }) => {
        const travelHeight = (travelEnd - start) / 60 * HOUR;
        const appointmentHeight = (end - travelEnd) / 60 * HOUR;
        return <button key={`${item.kind}:${item.id}`} type="button" onClick={() => setEditor({ item })} aria-label={itemLabel(item)} className={`calendar-block ${item.done ? "is-done" : ""}`} style={{ ...itemStyle(item), top: start / 60 * HOUR, height: Math.max(18, (end - start) / 60 * HOUR), left: `${lane / lanes * 100}%`, width: `${100 / lanes}%` }}>
          {travelHeight > 0 && <span className="calendar-travel" style={{ height: travelHeight }}>{travelHeight >= 16 && <span>{m.calendarView.leave(item.leaveTime!)}</span>}</span>}
          {appointmentHeight > 0 && <span className={`calendar-appointment ${appointmentHeight <= 34 ? "is-short" : ""}`} style={{ top: travelHeight }}><span className="calendar-start">{item.startTime}</span><span className="calendar-block-title">{item.title}{item.done ? ` ${m.calendarView.done}` : ""}</span></span>}
        </button>;
      })}{day === today && <div aria-label={m.calendarView.currentTime} className="pointer-events-none absolute z-20 w-full border-t-2 border-danger" style={{ top: clock / 60 * HOUR }} />}</div>)}</div></div>
    </div>}
    {editor && <CalendarDialog editor={editor} today={today} close={() => { setEditor(null); router.refresh(); }} />}
  </section>;
}
