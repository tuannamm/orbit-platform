"use client";

import { EmptyState } from "@/components/empty-state";
import { useEffect, useState } from "react";
import { calendarTask, calendarTasks } from "@/app/actions";
import type { Task } from "@/db/schema";
import { clock } from "@/lib/course";
import { formatCompactDate, formatTime } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { REMIND_DEFAULT, TASK_ESTIMATE_DEFAULT } from "@/lib/tasks";
import { DraftProvider, taskDraftKey, useDraftStore } from "./draft-store";
import { useProjectChoices } from "./project-store";
import { TaskEditorForm } from "./task-item";

type Mode = "newTask" | "fromProject" | "fromCourse";
type Choices = Awaited<ReturnType<typeof calendarTasks>>;

export function CalendarAdd({ date, time, today, close, appointment }: {
  date: string; time?: string; today: string; close: () => void; appointment: () => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const { openTask, updateTaskDraft, registerMounted } = useDraftStore();
  const [mode, setMode] = useState<Mode | null>(null);
  const projects = useProjectChoices().filter(p => p.status !== "done" && p.course === (mode === "fromCourse"));
  const [projectId, setProjectId] = useState("");
  const [rows, setRows] = useState<Choices>();
  const [query, setQuery] = useState("");
  const [taskId, setTaskId] = useState("");
  const [task, setTask] = useState<Task | null>();
  const [blank] = useState<Task>(() => ({
    id: crypto.randomUUID(), userId: "", createdAt: new Date(), completedAt: null, deletedAt: null,
    title: "", notes: "", checklist: [], plannedDate: date, startTime: time ?? null, dueDate: null,
    durationMinutes: TASK_ESTIMATE_DEFAULT, remindMinutes: REMIND_DEFAULT, travelMinutes: 0,
    important: null, urgent: null, projectId: null, stageId: null, projectPosition: 0,
    categoryId: null, categoryUndoId: null, seriesId: null, seriesDate: null,
  }));

  useEffect(() => {
    if (!projectId) return;
    let stale = false;
    calendarTasks(projectId).catch(() => null).then(result => {
      if (!stale) setRows(result);
    });
    return () => { stale = true; };
  }, [projectId]);

  useEffect(() => {
    if (!taskId) return;
    let stale = false;
    const unregister = registerMounted(taskDraftKey(taskId));
    calendarTask(projectId, taskId).catch(() => null).then(item => {
      if (stale) return;
      if (item) {
        openTask(item, today);
        updateTaskDraft(item.id, { plannedDate: date, ...(time && { startTime: time }) });
      }
      setTask(item);
    });
    return () => { stale = true; unregister(); };
  }, [projectId, taskId, today, date, time, openTask, updateTaskDraft, registerMounted]);

  if (!mode) return <div className="grid gap-2 p-4">
    {(["newTask", "fromProject", "fromCourse"] as const).map(key =>
      <button type="button" key={key} className="button justify-start" onClick={() => setMode(key)}>{m.calendarView[key]}</button>)}
    <button type="button" className="button justify-start" onClick={appointment}>{m.calendarView.addAppointment}</button>
    <button type="button" className="button button-quiet" onClick={close}>{m.projects.cancel}</button>
  </div>;

  if (mode === "newTask") return <DraftProvider>
    <TaskEditorForm creating task={blank} today={today} onSaved={close} onCancel={close} />
  </DraftProvider>;

  if (task) return <>
    {task.plannedDate && <p className="px-4 py-2 text-sm text-muted">
      {m.calendarView.previousDate} · {formatCompactDate(task.plannedDate, locale, today)} {task.startTime && formatTime(task.startTime.slice(0, 5), locale)}
    </p>}
    <TaskEditorForm task={task} today={today} onSaved={close} onCancel={close} />
  </>;

  return <div className="space-y-3 p-4">
    <fieldset disabled={!!taskId && task === undefined} className="min-w-0 space-y-3">
        <select className="field" aria-label={m.calendarView[mode]} value={projectId} onChange={event => {
          setProjectId(event.target.value);
          setRows(undefined);
          setQuery("");
          setTaskId("");
          setTask(undefined);
        }}>
          <option value="">{m.calendarView[mode]}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {!projects.length || rows?.length === 0 ? <EmptyState compact label={m.calendarView.noOpen} />
          : rows === null ? <p role="alert">{m.errors.projectInvalid}</p>
          : projectId && !rows ? <p role="status">{m.AppProjectsLoading.loading}</p>
          : rows && <>
            <input type="search" className="field" aria-label={m.calendarView.search} placeholder={m.calendarView.search}
              value={query} onChange={event => { setQuery(event.target.value); setTaskId(""); }} />
            <select className="field" aria-label={m.calendarView.chooseTask} value={taskId} onChange={event => { setTask(undefined); setTaskId(event.target.value); }}>
              <option value="">{m.calendarView.chooseTask}</option>
              {rows.filter(row => (row.stage + " " + row.title).toLowerCase().includes(query.trim().toLowerCase())).map(row =>
                <option key={row.id} value={row.id}>{row.stage ? row.stage + " · " : ""}{row.title}{row.videoSeconds ? " · " + clock(row.videoSeconds) : ""}{row.plannedDate ? " · " + formatCompactDate(row.plannedDate, locale, today) : ""}</option>)}
            </select>
          </>}
    </fieldset>
    {taskId && (task === null ? <p role="alert">{m.errors.projectInvalid}</p> : <p role="status">{m.AppProjectsLoading.loading}</p>)}
    <button type="button" className="button button-quiet" onClick={close}>{m.projects.cancel}</button>
  </div>;
}
