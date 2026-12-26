"use client";

import { useEffect, useRef, useState } from "react";
import { addTask, calendarTasks, updateTask } from "@/app/actions";
import { clock } from "@/lib/course";
import { formatCompactDate } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { ACTION_ERROR, callTaskAction, TASK_ESTIMATE_DEFAULT, TITLE_MAX } from "@/lib/tasks";
import { ActionAlert, type InlineError, withReminderWarning } from "./action-alert";
import { CategoryPicker } from "./category-picker";
import { EstimateInput } from "./estimate-input";
import { useProjectChoices } from "./project-store";
import { useUndo } from "./undo-toast";

type Mode = "newTask" | "fromProject" | "fromCourse";
type Choices = Awaited<ReturnType<typeof calendarTasks>>;

export function CalendarAdd({ date, today, close, appointment }: {
  date: string; today: string; close: () => void; appointment: () => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const { notify } = useUndo();
  const [mode, setMode] = useState<Mode | null>(null);
  const projects = useProjectChoices().filter(p => p.status !== "done" && p.course === (mode === "fromCourse"));
  const [projectId, setProjectId] = useState("");
  const [rows, setRows] = useState<Choices>();
  const [query, setQuery] = useState("");
  const [taskId, setTaskId] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [minutes, setMinutes] = useState(String(TASK_ESTIMATE_DEFAULT));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<InlineError | null>(null);
  const draft = useRef("");
  const selected = rows?.find(row => row.id === taskId);
  const existing = mode !== "newTask";
  const moving = selected?.plannedDate && selected.plannedDate !== date;

  useEffect(() => {
    if (!projectId) return;
    let stale = false;
    calendarTasks(projectId).catch(() => null).then(result => {
      if (!stale) setRows(result);
    });
    return () => { stale = true; };
  }, [projectId]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || (existing && !selected)) return;
    const form = new FormData(event.currentTarget);
    form.set("plannedDate", date);
    if (!existing) {
      draft.current ||= crypto.randomUUID();
      form.set("id", draft.current);
      form.set("categoryId", category ?? "");
    }
    setPending(true);
    const result = await callTaskAction(() => selected ? updateTask(selected.id, form) : addTask(form), ACTION_ERROR.save);
    setPending(false);
    if (!result.ok) {
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      return;
    }
    notify(withReminderWarning(m.calendarView.scheduled, result.reminderWarning, m.actionAlert.reminderWarning));
    close();
  }

  if (!mode) return <div className="grid gap-2 p-4">
    {(["newTask", "fromProject", "fromCourse"] as const).map(key =>
      <button type="button" key={key} className="button justify-start" onClick={() => setMode(key)}>{m.calendarView[key]}</button>)}
    <button type="button" className="button justify-start" onClick={appointment}>{m.calendarView.addAppointment}</button>
    <button type="button" className="button button-quiet" onClick={close}>{m.projects.cancel}</button>
  </div>;

  return <form onSubmit={submit} className="space-y-3 p-4">
    <fieldset disabled={pending} className="min-w-0 space-y-3">
      {existing ? <>
        <select className="field" aria-label={m.calendarView[mode]} value={projectId} onChange={event => {
          setProjectId(event.target.value);
          setRows(undefined);
          setQuery("");
          setTaskId("");
          setError(null);
        }}>
          <option value="">{m.calendarView[mode]}</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {!projects.length || rows?.length === 0 ? <p className="text-sm text-muted">{m.calendarView.noOpen}</p>
          : rows === null ? <p role="alert">{m.errors.projectInvalid}</p>
          : projectId && !rows ? <p role="status">{m.AppProjectsLoading.loading}</p>
          : rows && <>
            <input type="search" className="field" aria-label={m.calendarView.search} placeholder={m.calendarView.search}
              value={query} onChange={event => { setQuery(event.target.value); setTaskId(""); }} />
            <select className="field" aria-label={m.calendarView.chooseTask} value={taskId} onChange={event => setTaskId(event.target.value)}>
              <option value="">{m.calendarView.chooseTask}</option>
              {rows.filter(row => (row.stage + " " + row.title).toLowerCase().includes(query.trim().toLowerCase())).map(row =>
                <option key={row.id} value={row.id}>{row.stage ? row.stage + " · " : ""}{row.title}{row.videoSeconds ? " · " + clock(row.videoSeconds) : ""}{row.plannedDate ? " · " + formatCompactDate(row.plannedDate, locale, today) : ""}</option>)}
            </select>
            {selected && <p className="text-sm wrap-anywhere">{selected.title}{moving && <span className="block text-warn-ink">
              {formatCompactDate(selected.plannedDate!, locale, today)} → {formatCompactDate(date, locale, today)}
            </span>}</p>}
          </>}
      </> : <>
        <input className="field" name="title" required maxLength={TITLE_MAX} aria-label={m.quickAdd.titleLabel} placeholder={m.quickAdd.titlePlaceholder} />
        <EstimateInput value={minutes} onChange={setMinutes} />
        <CategoryPicker value={category} onChange={setCategory} disabled={pending} />
      </>}
      {(!existing || selected) && <label className="block text-sm font-medium">{m.quickAdd.startTime}
        <input key={taskId} type="time" name="startTime" className="field mt-1" defaultValue={selected?.startTime ?? ""} />
      </label>}
    </fieldset>
    {error && <ActionAlert error={error} />}
    <div className="flex justify-end gap-2">
      <button type="button" className="button button-quiet" disabled={pending} onClick={close}>{m.projects.cancel}</button>
      <button type="submit" className="button button-primary" disabled={pending || (existing && !selected)}>
        {moving ? m.calendarView.reschedule : m.calendarView.schedule}
      </button>
    </div>
  </form>;
}
