"use client";

import { EmptyState } from "@/components/empty-state";
import { useEffect, useRef, useState } from "react";
import { calendarTask, calendarTasks } from "@/app/actions";
import type { CalendarItem as Item } from "@/lib/calendar";
import { EventForm } from "./event-form";
import type { Task } from "@/db/schema";
import { clock } from "@/lib/course";
import { formatCalendarDayHeading, formatCompactDate, formatTime } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { REMIND_DEFAULT, TASK_ESTIMATE_DEFAULT } from "@/lib/tasks";
import { DraftProvider, eventDraftKey, taskDraftKey, useDraftStore } from "./draft-store";
import { useProjectChoices } from "./project-store";
import { TaskEditorForm } from "./task-item";

function searchable(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
}

type Choices = Awaited<ReturnType<typeof calendarTasks>>;

export function useCalendarChoices(enabled: boolean) {
  const [rows, setRows] = useState<Choices>();
  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    calendarTasks().catch(() => null).then(result => {
      if (!stale) setRows(result);
    });
    return () => { stale = true; };
  }, [enabled]);
  return rows;
}

export type Editor = { item: Item } | { date: string; time?: string };

export function CalendarDialog({ editor, today, close }: { editor: Editor; today: string; close: () => void }) {
  const m = useMessages();
  const locale = useLocale();
  const [appointment, setAppointment] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const { registerMounted } = useDraftStore();
  const item = "item" in editor ? editor.item : null;
  const key = item ? (item.kind === "task" ? taskDraftKey(item.id) : eventDraftKey(item.id)) : null;
  const rows = useCalendarChoices(!item);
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

export function CalendarAdd({ rows, date, time, today, close, appointment }: {
  rows: Choices;
  date: string; time?: string; today: string; close: () => void; appointment?: () => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const { openTask, updateTaskDraft, registerMounted } = useDraftStore();
  const picker = useRef<HTMLDivElement>(null);
  const [creating, setCreating] = useState(false);
  const projects = useProjectChoices();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const [limit, setLimit] = useState(30);
  const [selection, setSelection] = useState<{ projectId: string; id: string }>();
  const [task, setTask] = useState<Task | null>();
  const [blank] = useState<Task>(() => ({
    id: crypto.randomUUID(), userId: "", createdAt: new Date(), completedAt: null, deletedAt: null,
    title: "", notes: "", checklist: [], plannedDate: date, startTime: time ?? null, dueDate: null,
    durationMinutes: TASK_ESTIMATE_DEFAULT, remindMinutes: REMIND_DEFAULT, travelMinutes: 0,
    important: null, urgent: null, projectId: null, stageId: null, projectPosition: 0,
    categoryId: null, categoryUndoId: null, seriesId: null, seriesDate: null,
  }));

  useEffect(() => {
    if (!selection) return;
    const { projectId, id: taskId } = selection;
    let stale = false;
    const unregister = registerMounted(taskDraftKey(taskId));
    calendarTask(projectId, taskId).catch(() => null).then(item => {
      if (stale) return;
      if (item) {
        picker.current?.closest("dialog, [role=tabpanel]")?.scrollTo(0, 0);
        openTask(item, today);
        updateTaskDraft(item.id, { plannedDate: date, ...(time && { startTime: time }) });
      }
      if (!item) setSelection(undefined);
      setTask(item);
    });
    return () => { stale = true; unregister(); };
  }, [selection, today, date, time, openTask, updateTaskDraft, registerMounted]);

  if (creating) return <DraftProvider>
    <TaskEditorForm creating task={blank} today={today} onSaved={close} onCancel={close} />
  </DraftProvider>;

  if (task) return <>
    {task.plannedDate && <p className="px-4 py-2 text-sm text-muted">
      {m.calendarView.previousDate} · {formatCompactDate(task.plannedDate, locale, today)} {task.startTime && formatTime(task.startTime.slice(0, 5), locale)}
    </p>}
    <TaskEditorForm task={task} today={today} onSaved={close} onCancel={close} />
  </>;

  const terms = searchable(query).split(/\s+/).filter(Boolean);
  const byProject = Map.groupBy(rows ?? [], row => row.projectId);
  const groups = projects.flatMap(project => {
    if (expanded && expanded !== project.id) return [];
    const items = byProject.get(project.id) ?? [];
    const matches = terms.length ? items.filter(row => {
      const text = searchable([project.name, row.stage, row.title].join(" "));
      return terms.every(term => text.includes(term));
    }) : items;
    if (!matches.length && !expanded) return [];
    return [{ project, matches }];
  });

  return <div ref={picker} className="p-4">
    {appointment && <div className="mb-3 grid grid-cols-2 gap-2">
      <button type="button" className="button px-1" disabled={!!selection} onClick={() => setCreating(true)}>
        <svg className="size-4 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
        {m.calendarView.newTask}
      </button>
      <button type="button" className="button px-1" disabled={!!selection} onClick={appointment}>
        <svg className="size-4 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18" /></svg>
        {m.calendarView.appointment}
      </button>
    </div>}
    <div className="sticky top-0 z-10 flex items-center gap-1 bg-surface py-1">
      <input type="search" className="field min-w-0" aria-label={m.calendarView.search} placeholder={m.calendarView.search}
        value={query} onChange={event => { setQuery(event.target.value); setLimit(30); event.currentTarget.closest("dialog, [role=tabpanel]")?.scrollTo(0, 0); }} />
      <button type="button" className="button button-quiet border-0 px-2" onClick={close}>{m.projects.cancel}</button>
    </div>
    {(rows === null || task === null) && <p role="alert">{m.errors.projectInvalid}</p>}
    {rows && !groups.length && <EmptyState label={m.calendarView.noOpen} />}
    <fieldset className="min-w-0 divide-y divide-line" disabled={!!selection} aria-busy={!!selection}>
      {groups.map(({ project, matches }) => {
        const open = expanded === project.id;
        const preview = !open && !terms.length;
        const visible = preview ? [matches.find(row => !row.plannedDate) ?? matches[0]] : matches.slice(0, limit);
        return <section key={project.id} className="pb-1">
          <button type="button" aria-expanded={open} className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-accent"
            onClick={event => {
              setExpanded(open ? "" : project.id);
              setLimit(30);
              event.currentTarget.closest("dialog, [role=tabpanel]")?.scrollTo(0, 0);
            }}>
            <span className="truncate">{project.name}</span>
            <span className="ml-auto text-xs font-normal tabular-nums text-muted">{matches.length}</span>
            <svg className={open ? "size-4 rotate-180" : "size-4"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          {!matches.length && <EmptyState compact label={m.calendarView.noOpen} />}
          {visible.map(row => <button type="button" key={row.id} onClick={() => { setTask(undefined); setSelection(row); }}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg py-2 text-left hover:bg-surface-2 active:bg-surface-2">
            <span className="min-w-0 flex-1">
              <span className={`text-sm font-medium break-words ${preview ? "line-clamp-2" : "block"}`}>{row.title}</span>
              {(row.stage || row.plannedDate) && <span className="mt-0.5 block truncate text-xs text-muted">
                {[row.plannedDate && formatCompactDate(row.plannedDate, locale, today), row.stage].filter(Boolean).join(" · ")}
              </span>}
            </span>
            {selection?.id === row.id ? <span role="status" className="text-xs text-muted">{m.AppProjectsLoading.loading}</span>
              : row.videoSeconds && <span className="text-xs tabular-nums text-muted">{clock(row.videoSeconds)}</span>}
          </button>)}
          {!preview && matches.length > limit && <button type="button" className="button button-quiet w-full" onClick={() => setLimit(limit + 30)}>{m.calendarView.showMore}</button>}
        </section>;
      })}
    </fieldset>
  </div>;
}
