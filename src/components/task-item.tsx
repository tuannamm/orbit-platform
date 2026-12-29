"use client";

import { clock, youtubeLink } from "@/lib/course";

import { useMessages, useLocale } from "@/lib/i18n/provider";
import { ProjectLabel } from "./project-label";
import { useProjectChoices } from "./project-store";
import { ItemTitle } from "./item-title";
import { RowEditor, useRowEditorDraft, useRowEditorOpen } from "./row-editor";
import { RepeatMark } from "./repeat-mark";
import { ChecklistEditor, ChecklistMark, flushChecklist } from "./checklist";
import { TaskFilesEditor, TaskFilesMark } from "./task-files";
import { QUADRANTS, quadrantPriority, taskPriority, type MatrixSelection } from "@/lib/matrix";

import { EndTimeField } from "@/components/end-time-field";
import { TravelSelect } from "@/components/travel-select";
import { EstimateInput, isEstimateErrorKey } from "@/components/estimate-input";
import type { ProjectReorder } from "./project-drag";
import { SwipeRow } from "@/components/swipe-row";
import { CategoryPicker } from "@/components/category-picker";
import { CategoryLabel } from "@/components/category-label";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { addTask, applySeriesChanges, restoreSeries, setTaskDone, updateTask, type SeriesApply, type SeriesStopUndo } from "@/app/actions";
import {
  ActionAlert,
  type InlineError,
  withReminderWarning,
} from "@/components/action-alert";
import { DatePickerField } from "@/components/date-picker";
import {
  initialTaskFields,
  taskDraftUpdate,
  taskDraftKey,
  type TaskDraftFields,
  useDraftStore,
} from "@/components/draft-store";
import { useCloseOnOutside } from "@/components/use-close-on-outside";
import { useUndo } from "@/components/undo-toast";
import type { Task } from "@/db/schema";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { taskSnapshotFromItem } from "@/lib/timeline";
import {
  ACTION_ERROR,
  type ActionResult,
  callTaskAction,
  localDate,
  NOTES_MAX,
  TITLE_MAX,
} from "@/lib/tasks";
import { formatDayMonth, formatDuration, formatHours, formatShortTaskDate, formatTime } from "@/lib/i18n/format";

type TaskError = InlineError & { source: "row" | "form" };

function FlagIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className ?? "size-3.5 shrink-0"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4v16" />
      <path d="M5 5h12l-2.5 4.5L17 14H5" />
    </svg>
  );
}

export function notifyTaskUpdate(
  notify: ReturnType<typeof useUndo>["notify"],
  m: ReturnType<typeof useMessages>,
  savedMessage: string,
  result: { reminderWarning?: true; seriesApply?: SeriesApply; seriesStopUndo?: SeriesStopUndo },
) {
  if (result.seriesStopUndo) {
    const undo = result.seriesStopUndo;
    notify(
      withReminderWarning(m.series.stopped, result.reminderWarning, m.actionAlert.reminderWarning),
      async () => {
        const restored = await callTaskAction(() => restoreSeries(undo), ACTION_ERROR.update);
        if (!restored.ok) {
          notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
          return;
        }
        notify(withReminderWarning(m.series.restored, restored.reminderWarning, m.actionAlert.reminderWarning));
      },
    );
    return;
  }
  if (result.seriesApply) {
    const apply = result.seriesApply;
    notify(
      withReminderWarning(savedMessage, result.reminderWarning, m.actionAlert.reminderWarning),
      async () => {
        const applied = await callTaskAction(() => applySeriesChanges(apply), ACTION_ERROR.update);
        if (!applied.ok) {
          notify(applied.error, undefined, { unauthenticated: applied.code === "unauthenticated" });
          return;
        }
        notify(withReminderWarning(m.series.appliedToLater, applied.reminderWarning, m.actionAlert.reminderWarning));
      },
      { actionLabel: m.series.applyToLater },
    );
    return;
  }
  notify(withReminderWarning(savedMessage, result.reminderWarning, m.actionAlert.reminderWarning));
}

function YoutubeButton({ href, seconds }: { href: string; seconds?: number }) {
  const label = useMessages().projects.watchYoutube;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={seconds ? `${label} · ${clock(seconds)}` : label} title={label}
      className={`inline-flex h-11 shrink-0 items-center justify-center rounded-lg hover:bg-line ${seconds ? "gap-1 px-1 text-xs font-medium tabular-nums text-muted sm:text-sm [&_svg]:w-5" : "w-11"}`}>
      <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
        <rect y="1" width="26" height="18" rx="5" fill="#f03" />
        <path fill="white" d="M10.5 6v8l7-4z" />
      </svg>
      {seconds && clock(seconds)}
    </a>
  );
}

export function LessonFooter({ seconds, youtube, categoryId, children }: {
  seconds: number; youtube: string | null; categoryId?: string | null; children: React.ReactNode;
}) {
  const m = useMessages();
  return <div className="col-span-2 col-start-2 flex min-w-0 items-center justify-between gap-2 pr-2 py-1 has-[a]:py-0">
    <div className="flex min-w-0 items-center gap-2 [&>span]:text-xs sm:[&>span]:text-sm [&>span:first-child:not(:last-child)]:max-w-[44%] [&>span:first-child:not(:last-child)]:shrink-0">
      {categoryId && <CategoryLabel categoryId={categoryId} />}
      {children}
    </div>
    {youtube ? <YoutubeButton href={youtube} seconds={seconds} />
      : <span className="shrink-0 text-xs text-muted tabular-nums sm:text-sm" title={m.projects.videoTime}>{clock(seconds)}</span>}
  </div>;
}

export function TaskEditorForm({
  task,
  today,
  onSaved,
  onCancel,
  creating = false,
  inlineTitle = false,
}: {
  task: Task;
  today: string;
  onSaved?: () => void;
  onDeleted?: () => void;
  onCancel?: () => void;
  creating?: boolean;
  inlineTitle?: boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  const { notify } = useUndo();
  const {
    drafts,
    openTask,
    updateTaskDraft,
    closeDraft,
    acquireFlight,
    releaseFlight,
    markTitleError,
  } = useDraftStore();

  const key = taskDraftKey(task.id);
  const editorOpen = useRowEditorOpen();
  const stored = useRowEditorDraft(drafts[key]);
  // Always diff against the item captured when the draft was opened, not a freshly fetched prop after remount.
  const baselineTask = stored && stored.kind === "task" ? stored.item : task;
  const fields =
    stored && stored.kind === "task" ? stored.fields : initialTaskFields(task);

  const projects = useProjectChoices();
  const project = projects.find(project => project.id === fields.projectId);
  const youtube = youtubeLink(fields.notes);
  const baseline = taskSnapshotFromItem(baselineTask);
  // Online lessons need no reminder, travel or repeat. Values set earlier stay visible so they can be cleared.
  const showMoreTime = !(task.videoSeconds || project?.course) || Number(fields.travelMinutes) > 0 || fields.repeatsWeekly
    || Number(baseline.travelMinutes) > 0 || Boolean(baselineTask.repeatsWeekly);

  const [timeOpen, setTimeOpen] = useState(false);
  const timeId = useId();
  const [error, setError] = useState<(InlineError & { fields: TaskDraftFields }) | null>(null);
  const shownError = error && (error.unauthenticated || error.fields === fields) ? error : null;
  const estimateError = shownError && isEstimateErrorKey(shownError.message) ? m.errors[shownError.message] : null;
  const formError = shownError && !isEstimateErrorKey(shownError.message) ? shownError : null;
  const [pending, startTransition] = useTransition();
  const formRef = useCloseOnOutside(editorOpen);
  const estimateRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editorOpen && !stored) openTask(task, today);
  }, [stored, openTask, task, today, editorOpen]);

  const liveToday = localDate();
  const dateConflict = Boolean(
    !project?.course && fields.plannedDate && fields.dueDate && fields.plannedDate > fields.dueDate,
  );

  async function submitUpdate() {
    if (!editorOpen || !acquireFlight(key)) return;
    if (!await flushChecklist(task.id)) { releaseFlight(key); return; }
    const changedEntries = taskDraftUpdate(baselineTask, fields);
    const unchanged = changedEntries.length === 0 || (baselineTask.durationMinutes === null && changedEntries.length === 1 && changedEntries[0][0] === "durationMinutes" && changedEntries[0][1] === "");
    if (!creating && unchanged) {
      releaseFlight(key);
      closeDraft(key);
      onSaved?.();
      return;
    }
    if (!fields.durationMinutes && (!task.videoSeconds || fields.startTime)) {
      releaseFlight(key);
      setError({ message: "estimateRequired", unauthenticated: false, fields });
      estimateRef.current?.focus({ preventScroll: true });
      return;
    }

    const form = new FormData();
    for (const [fieldKey, value] of changedEntries) {
      form.set(fieldKey, value);
    }

    if (creating) {
      form.set("id", task.id);
      form.set("title", fields.title);
      form.set("plannedDate", fields.plannedDate ?? "");
      form.set("startTime", fields.startTime);
      form.set("durationMinutes", fields.durationMinutes);
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(
          () => creating ? addTask(form) : updateTask(task.id, form),
          ACTION_ERROR.save,
        );
        if (!result.ok) {
          if (result.error === "titleRequired" || result.error === "titleLength" || result.error === "titleInvalid") markTitleError(key);
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
            fields,
          });
          return;
        }
        closeDraft(key);
        if (creating) {
          notifyTaskUpdate(notify, m, m.quickAdd.taskAdded, result);
          onSaved?.();
          return;
        }
        const previousQuadrant = taskPriority(baselineTask, liveToday).quadrant;
        const nextQuadrant = taskPriority(fields, liveToday).quadrant;
        const savedMessage =
          fields.projectId !== baselineTask.projectId ? (project ? m.projectLinks.movedToProject(project.name) : m.projectLinks.removedFromProject) : fields.stageId !== baselineTask.stageId ? m.projectLinks.movedToStage(project?.stages.find(stage => stage.id === fields.stageId)?.name ?? m.projectLinks.noStage) : nextQuadrant !== previousQuadrant ? m.matrix.moved(m.matrix[nextQuadrant]) : m.taskItem.saved(fields.title.trim() || task.title);
        notifyTaskUpdate(notify, m, savedMessage, result);
        onSaved?.();
      } finally {
        releaseFlight(key);
      }
    });
  }

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(submitUpdate);
  }


  return (
    <form
      ref={formRef}
      data-editor-open={editorOpen ? "true" : undefined}
      className="flex flex-col gap-4 border-t border-line bg-bg px-3 pt-3 sm:px-4"
      noValidate
      onSubmit={handleSave}
    >
      {creating ? <input className="field" name="title" maxLength={TITLE_MAX} required disabled={pending}
        aria-label={m.taskItem.title} placeholder={m.taskItem.title} value={fields.title}
        onChange={event => updateTaskDraft(task.id, { title: event.target.value })} />
        : !inlineTitle && <ItemTitle open value={fields.title} savedValue={baselineTask.title} label={m.taskItem.title} onChange={title => updateTaskDraft(task.id, { title })} titleErrorVersion={stored?.titleErrorVersion} />}
      {!inlineTitle && task.videoSeconds && <div className="-mt-4">
        <LessonFooter seconds={task.videoSeconds} youtube={youtube} categoryId={fields.categoryId}>
          <ProjectLabel projectId={fields.projectId} name={project?.name} compact />
        </LessonFooter>
      </div>}
      <fieldset className="min-w-0 space-y-3 [&_label]:font-medium [&_label]:text-muted">
        <legend className={task.videoSeconds ? "sr-only" : "mb-2 flex w-full items-center gap-1 text-sm font-semibold text-ink"}>
          <span className="mr-auto">{m.editor.time}</span>
          {!task.videoSeconds && youtube && <span className="-my-3 -mr-2 inline-flex"><YoutubeButton href={youtube} /></span>}
        </legend>
        <div className={`grid grid-cols-2 items-start gap-3 ${project?.course && !task.videoSeconds ? "[&>:first-child]:col-span-2" : ""}`}>
            <DatePickerField
              name="plannedDate"
              label={m.taskItem.plannedDay}
              title={m.taskItem.choosePlannedDay}
              value={fields.plannedDate}
              today={today}
              loadCounts={loadMonthCountsClient}
              onChange={(next) =>
                updateTaskDraft(task.id, {
                  plannedDate: next,
                  startTime: next ? fields.startTime : "",
                })
              }
            />
            {task.videoSeconds && <EstimateInput optional
              inputRef={estimateRef} value={fields.durationMinutes} disabled={pending} error={estimateError}
              onChange={durationMinutes => updateTaskDraft(task.id, { durationMinutes })}
            />}
            {!project?.course && <DatePickerField
              name="dueDate"
              label={m.taskItem.dueDate}
              title={m.taskItem.chooseDueDate}
              value={fields.dueDate}
              today={today}
              loadCounts={loadMonthCountsClient}
              onChange={(next) => updateTaskDraft(task.id, { dueDate: next })}
            />}
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              {m.taskItem.startTime}
              <input
                className="field font-normal"
                name="startTime"
                type="time"
                value={fields.startTime}
                onChange={(event) => {
                  const val = event.target.value;
                  updateTaskDraft(task.id, {
                    startTime: val,
                    plannedDate:
                      val && !fields.plannedDate ? localDate() : fields.plannedDate,
                  });
                }}
              />
            </label>
            <EndTimeField
              start={fields.startTime}
              minutes={Number(fields.durationMinutes)}
              disabled={pending}
              onStart={startTime => updateTaskDraft(task.id, { startTime, plannedDate: fields.plannedDate ?? localDate() })}
              onMinutes={minutes => updateTaskDraft(task.id, { durationMinutes: String(minutes) })}
            />
        </div>
      {dateConflict && fields.plannedDate && fields.dueDate && (
        <p
          role="status"
          className="rounded-xl border border-warn-line bg-warn-bg px-3 py-2 text-sm text-warn-ink"
        >
          {m.common.plannedAfterDue(formatDayMonth(fields.plannedDate, locale), formatDayMonth(fields.dueDate, locale))}
        </p>
      )}
      {fields.repeatsWeekly && !fields.plannedDate && (
        <p
          role="status"
          className="rounded-xl border border-warn-line bg-warn-bg px-3 py-2 text-sm text-warn-ink"
        >
          {m.series.needsPlannedDay}
        </p>
      )}
        {(!task.videoSeconds || showMoreTime) && <div className={showMoreTime && !task.videoSeconds
          ? "@container grid grid-cols-[minmax(5.75rem,1fr)_minmax(0,2fr)] items-start gap-3" : ""}>
          {!task.videoSeconds && (
            <EstimateInput
              inputRef={estimateRef}
              value={fields.durationMinutes}
              disabled={pending}
              error={estimateError}
              onChange={(durationMinutes) =>
                updateTaskDraft(task.id, { durationMinutes })
              }
            />
          )}
          {showMoreTime && <button type="button" aria-expanded={timeOpen} aria-controls={timeId}
            className="group flex w-full min-w-0 cursor-pointer flex-col gap-1 text-left text-sm text-muted"
            onClick={() => setTimeOpen(open => !open)}>
            <span className="font-medium @max-[18rem]:text-xs @max-[18rem]:leading-5">{m.editor.moreTime}</span>
            <span className="flex min-h-11 w-full items-center justify-between gap-1 rounded-lg border border-line bg-surface px-3 text-ink group-hover:bg-surface-2 @max-[18rem]:px-2 @max-[18rem]:text-xs">
              <span className="truncate">{[
                fields.remindMinutes ? m.editor.remindSummary(fields.remindMinutes) : m.taskItem.noReminder,
                Number(fields.travelMinutes) > 0 && m.editor.travelSummary(formatDuration(Number(fields.travelMinutes), locale)),
                fields.repeatsWeekly && m.series.repeatsWeekly,
              ].filter(Boolean).join(" · ")}</span>
              <svg className="size-5 shrink-0 text-muted transition-transform group-aria-expanded:rotate-180 motion-reduce:transition-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </button>}
        </div>}
        {showMoreTime && <div id={timeId} hidden={!timeOpen} className="grid grid-cols-2 items-end gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              {m.taskItem.remindBefore}
              <input
                className="field font-normal"
                name="remindMinutes"
                type="number"
                min={0}
                max={1440}
                step={5}
                inputMode="numeric"
                placeholder={m.taskItem.noReminder}
                value={fields.remindMinutes}
                onChange={(event) =>
                  updateTaskDraft(task.id, { remindMinutes: event.target.value })
                }
              />
            </label>
            <TravelSelect value={fields.travelMinutes} stored={baseline.travelMinutes} onChange={(travelMinutes) => updateTaskDraft(task.id, { travelMinutes })} />
            <label className="col-span-2 flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
              {m.series.repeat}
              <select
                className="field min-w-0 truncate font-normal"
                name="repeatsWeekly"
                value={fields.repeatsWeekly ? "weekly" : ""}
                disabled={pending || !!task.videoSeconds}
                onChange={(event) =>
                  updateTaskDraft(task.id, { repeatsWeekly: event.target.value === "weekly" })
                }
              >
                <option value="">{m.series.no}</option>
                <option value="weekly">{m.series.weekly}</option>
              </select>
            </label>
        </div>}
      </fieldset>

      <fieldset className="min-w-0 space-y-3 border-t border-line pt-3 [&_label]:font-medium [&_label]:text-muted">
        <legend className="float-left mb-2 w-full text-sm font-semibold text-ink">{m.editor.organize}</legend>
        {!baselineTask.projectId && <label className="clear-both flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
          {m.editor.belongsTo}
          <select className="field min-w-0 truncate font-normal" name="projectId" value={fields.projectId ?? ""} disabled={pending} onChange={event => updateTaskDraft(task.id, { projectId: event.target.value || null, stageId: null })}>
            <option value="">{m.editor.standalone}</option>
            {[false, true].map(course => {
              const choices = projects.filter(project => project.course === course && project.status !== "done");
              return choices.length > 0 && <optgroup key={String(course)} label={course ? m.projects.course : m.projects.regular}>
                {choices.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </optgroup>;
            })}
          </select>
        </label>}
        {!fields.projectId && (
          <CategoryPicker value={fields.categoryId} onChange={categoryId => updateTaskDraft(task.id, { categoryId })} disabled={pending} />
        )}
        {project && project.stages.length > 0 && <label className="clear-both flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
          {m.projectLinks.stage}
          <select className="field min-w-0 truncate font-normal" name="stageId" value={fields.stageId ?? ""} disabled={pending} onChange={event => updateTaskDraft(task.id, { stageId: event.target.value || null })}>
            <option value="">{m.projectLinks.noStage}</option>
            {project.stages.map(stage => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
          </select>
        </label>}
        <label className="clear-both flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
          {m.matrix.title}
          <select className="field min-w-0 truncate font-normal" name="quadrant" disabled={pending}
            value={taskPriority(fields, liveToday).quadrant}
            onChange={event => updateTaskDraft(task.id, quadrantPriority(event.target.value as MatrixSelection))}>
            <option value="unsorted">{m.matrix.unsorted}</option>
            {QUADRANTS.map(key => <option key={key} value={key}>{m.matrix[key]}</option>)}
          </select>
        </label>
      </fieldset>

      <div className="flex flex-col gap-2 border-t border-line pt-3">
            <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
              {m.taskItem.notes}
              <textarea
                className="field min-h-24 max-h-60 resize-none overflow-y-auto font-normal [field-sizing:content]"
                name="notes"
                rows={3}
                value={fields.notes}
                onChange={(event) =>
                  updateTaskDraft(task.id, { notes: event.target.value })
                }
                maxLength={NOTES_MAX}
              />
            </label>
          {creating ? <p className="text-sm text-muted">{m.calendarView.afterCreate}</p> : <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2">
            <ChecklistEditor taskId={task.id} initialItems={task.checklist} />
            <TaskFilesEditor taskId={task.id} initialCount={task.fileCount} />
          </div>}
      </div>
      <div className="form-actions">
        {formError && <ActionAlert error={formError} className="w-full" />}
        {onCancel && (
          <button
            data-close-task=""
            type="button"
            className="button button-quiet"
            disabled={pending}
            onClick={() => startTransition(async () => {
              if (!await flushChecklist(task.id)) return;
              closeDraft(key);
              onCancel();
            })}
          >
            {m.taskItem.close}
          </button>
        )}
        <button type="submit" className="button button-primary grow sm:grow-0" disabled={pending}>
          {creating ? m.calendarView.createTask : m.taskItem.saveChanges}
        </button>
      </div>
    </form>
  );
}

export function TaskItem({ task, courseId, today, listDate = today, actions, badge, reorder, showProject = true }: { task: Task; courseId?: string; today: string; listDate?: string; actions?: React.ReactNode; badge?: React.ReactNode; reorder?: ProjectReorder; showProject?: boolean }) {
  const m = useMessages();
  const projects = useProjectChoices();
  const projectName = task.projectName === undefined ? projects.find(project => project.id === task.projectId)?.name : task.projectName;
  const lesson = !!task.videoSeconds;
  const locale = useLocale();
  const { notify } = useUndo();
  const { drafts, openTask, closeDraft, registerMounted, updateTaskDraft } = useDraftStore();
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const key = taskDraftKey(task.id);
  const draft = drafts[key];
  const youtube = youtubeLink(draft?.kind === "task" ? draft.fields.notes : task.notes);
  const editing = Boolean(draft);

  const [error, setError] = useState<TaskError | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => registerMounted(key), [registerMounted, key]);

  function closeEditor() {
    startTransition(async () => {
      if (!await flushChecklist(task.id)) return;
      closeDraft(key);
      requestAnimationFrame(() => openButtonRef.current?.focus({ preventScroll: true }));
    });
  }

  const done = task.completedAt !== null;
  const plannedDay = task.plannedDate ?? task.dueDate;
  const completedDay = task.completedAt && localDate(new Date(task.completedAt));
  // Only worth showing when the task was finished on another day than planned.
  const doneElsewhere = completedDay && plannedDay && completedDay !== plannedDay ? completedDay : null;
  const late = !done && task.dueDate !== null && task.dueDate < today;

  function handleRowAction(action: () => Promise<ActionResult>) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await callTaskAction(action, ACTION_ERROR.update);
      if (!result.ok) {
        setError({
          source: "row",
          message: result.error,
          unauthenticated: result.code === "unauthenticated",
        });
      } else if (result.reminderWarning) {
        notify(m.actionAlert.reminderWarning);
      }
    });
  }

  const inlineMeta = !lesson || showProject;
  const metadata = (
    <span className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted tabular-nums ${inlineMeta ? "mt-0.5" : ""}`}>
      {!lesson && showProject && projectName && <span className="flex w-full"><ProjectLabel projectId={task.projectId} name={projectName} /></span>}
      {doneElsewhere && <span className="font-medium text-accent">{m.taskItem.doneOn(formatShortTaskDate(doneElsewhere, today, locale))}</span>}
      {task.repeatsWeekly && <RepeatMark />}
      <ChecklistMark items={task.checklist} />
      <TaskFilesMark count={task.fileCount} />
      {task.plannedDate && task.plannedDate !== listDate && (
        <span>
          <span className="sr-only">{m.taskItem.plannedLabel(formatShortTaskDate(task.plannedDate, today, locale))}</span>
          <span aria-hidden="true">{doneElsewhere ? m.taskItem.plannedLabel(formatShortTaskDate(task.plannedDate, today, locale)) : formatShortTaskDate(task.plannedDate, today, locale)}</span>
        </span>
      )}
      {(!lesson || !showProject) && <CategoryLabel categoryId={task.categoryId} />}
      {task.startTime && <span>{formatTime(task.startTime, locale)}</span>}
      {task.durationMinutes ? (
        <span>
          {locale === "en" ? (
            <>
              <span className="sr-only">{formatHours(task.durationMinutes, locale, "long")}</span>
              <span aria-hidden="true">{formatHours(task.durationMinutes, locale)}</span>
            </>
          ) : (
            formatHours(task.durationMinutes, locale)
          )}
        </span>
      ) : (
        <span className={lesson ? "sr-only" : "text-quiet"}>{m.estimate.missing}</span>
      )}
      {task.dueDate && (
        <span className={`inline-flex items-center gap-1 ${late ? "font-semibold text-warn-ink" : ""}`}>
          <FlagIcon />
          <span className="sr-only">
            {m.taskItem.dueLabel(formatShortTaskDate(task.dueDate, today, locale), late)}
          </span>
          <span aria-hidden="true">{formatShortTaskDate(task.dueDate, today, locale)}</span>
        </span>
      )}
    </span>
  );

  return (
    <SwipeRow task={task} courseId={courseId} reorder={reorder} editing={editing} id={task.id} title={task.title} kind="task" className={pending ? "opacity-60" : undefined}>
      <div className={lesson ? "grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-start px-1 pt-1 pb-1 [&_[data-item-title]]:pt-2.5 [&_[data-item-title]]:pb-0" : "flex items-start gap-2 px-2 py-2"}>
        <label className="flex size-[44px] shrink-0 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            className="size-[20px] accent-accent"
            aria-label={m.taskItem.doneLabel(task.title)}
            checked={done}
            disabled={pending}
            onChange={() => handleRowAction(() => setTaskDone(task.id, !done))}
          />
        </label>
        <div className={lesson ? "contents" : "flex min-w-0 flex-1 items-start gap-2"}>
          <ItemTitle
            closeOnTap
            open={editing}
            value={draft?.kind === "task" ? draft.fields.title : task.title}
            savedValue={draft?.kind === "task" ? draft.item.title : task.title}
            label={m.taskItem.title}
            buttonRef={openButtonRef}
            onOpen={() => { setError(null); openTask(task, today); }}
            onChange={title => updateTaskDraft(task.id, { title })}
            titleErrorVersion={drafts[key]?.titleErrorVersion}
            titleClassName={`font-medium ${lesson ? "text-pretty" : ""} ${done ? "text-muted" : "text-ink"} ${done && !lesson ? "line-through" : ""}`}
            badge={badge}
            metadata={inlineMeta ? metadata : undefined}
          />
          {!lesson && !editing && youtube && <YoutubeButton href={youtube} />}
          <button type="button" className="row-toggle" aria-label={editing ? m.taskItem.close : task.title} aria-expanded={editing} disabled={pending} onClick={() => editing ? closeEditor() : openTask(task, today)}><svg className="row-chevron size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
        </div>
        {task.videoSeconds && <LessonFooter seconds={task.videoSeconds} youtube={youtube} categoryId={showProject ? task.categoryId : null}>
          {showProject ? <ProjectLabel projectId={task.projectId} name={projectName} compact /> : metadata}
        </LessonFooter>}
      </div>

      {error?.source === "row" && <ActionAlert error={error} className="mx-3 mb-3" />}
      {!editing && actions}

      <RowEditor open={editing}>
        <TaskEditorForm
          task={task}
          inlineTitle
          today={today}
          onSaved={() => closeDraft(key)}
          onDeleted={() => closeDraft(key)}
          onCancel={closeEditor}
        />
      </RowEditor>
    </SwipeRow>
  );
}
