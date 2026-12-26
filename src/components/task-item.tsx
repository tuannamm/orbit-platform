"use client";

import { useMessages, useLocale } from "@/lib/i18n/provider";
import { TaskSwitch } from "./task-switch";
import { taskPriority } from "@/lib/matrix";

import { TravelSelect } from "@/components/travel-select";
import { SwipeRow } from "@/components/swipe-row";
import { CategoryPicker } from "@/components/category-picker";
import { CategoryLabel } from "@/components/category-label";
import { useEffect, useRef, useState, useTransition } from "react";
import { setTaskDone, updateTask } from "@/app/actions";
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
import { formatDayMonth, formatDuration, formatShortTaskDate, formatTime } from "@/lib/i18n/format";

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

export function TaskEditorForm({
  task,
  today,
  onSaved,
  onCancel,
  inlineTitle = false,
}: {
  task: Task;
  today: string;
  onSaved?: () => void;
  onDeleted?: () => void;
  onCancel?: () => void;
  inlineTitle?: boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  const { notify } = useUndo();
  const {
    drafts,
    openTask,
    updateTaskDraft,
    setTaskToday,
    closeDraft,
    acquireFlight,
    releaseFlight,
  } = useDraftStore();

  const key = taskDraftKey(task.id);
  const stored = drafts[key];
  // Always diff against the item captured when the draft was opened, not a freshly fetched prop after remount.
  const baselineTask = stored && stored.kind === "task" ? stored.item : task;
  const fields =
    stored && stored.kind === "task" ? stored.fields : initialTaskFields(task);

  const baseline = taskSnapshotFromItem(baselineTask);

  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useCloseOnOutside();

  useEffect(() => {
    if (!stored) openTask(task, today);
  }, [stored, openTask, task, today]);

  const liveToday = localDate();
  const dateConflict = Boolean(
    fields.plannedDate && fields.dueDate && fields.plannedDate > fields.dueDate,
  );

  function submitUpdate() {
    if (!acquireFlight(key)) return;
    const changedEntries = taskDraftUpdate(baselineTask, fields);
    if (changedEntries.length === 0) {
      releaseFlight(key);
      closeDraft(key);
      onSaved?.();
      return;
    }

    const form = new FormData();
    for (const [fieldKey, value] of changedEntries) {
      form.set(fieldKey, value);
    }

    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(
          () => updateTask(task.id, form),
          ACTION_ERROR.save,
        );
        if (!result.ok) {
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
          });
          return;
        }
        closeDraft(key);
        const previousQuadrant = taskPriority(baselineTask, liveToday).quadrant;
        const nextQuadrant = taskPriority({ important: fields.important, urgent: fields.urgent, dueDate: fields.dueDate }, liveToday).quadrant;
        notify(
          withReminderWarning(
            nextQuadrant !== previousQuadrant ? m.matrix.moved(m.matrix[nextQuadrant]) : m.taskItem.saved(fields.title.trim() || task.title),
            result.reminderWarning,
            m.actionAlert.reminderWarning,
          ),
        );
        onSaved?.();
      } finally {
        releaseFlight(key);
      }
    });
  }

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitUpdate();
  }


  return (
    <form
      ref={formRef}
      data-editor-open="true"
      className="flex flex-col gap-4 border-t border-line bg-bg px-3 py-4 sm:px-4"
      noValidate
      onSubmit={handleSave}
    >
      <CategoryPicker value={fields.categoryId} onChange={categoryId => updateTaskDraft(task.id, { categoryId })} disabled={pending} />
      <div className="space-y-1">
        <TaskSwitch checked={fields.important === true} disabled={pending} onChange={important => updateTaskDraft(task.id, { important })}>{m.matrix.important}</TaskSwitch>
        <TaskSwitch checked={taskPriority({ important: fields.important, urgent: fields.urgent, dueDate: fields.dueDate }, liveToday).urgent} disabled={pending} onChange={urgent => updateTaskDraft(task.id, { urgent: urgent === taskPriority({ important: null, urgent: null, dueDate: fields.dueDate }, liveToday).urgent ? null : urgent })}>{m.matrix.urgent}</TaskSwitch>
        {fields.urgent === null ? <p className="text-xs text-muted">{m.matrix.automaticUrgency}</p> : <button type="button" className="min-h-11 cursor-pointer text-sm text-accent underline" disabled={pending} onClick={() => updateTaskDraft(task.id, { urgent: null })}>{m.matrix.useAutomatic}</button>}
      </div>
      {dateConflict && fields.plannedDate && fields.dueDate && (
        <p
          role="status"
          className="rounded-xl border border-warn-line bg-warn-bg px-3 py-2 text-sm text-warn-ink"
        >
          {m.common.plannedAfterDue(formatDayMonth(fields.plannedDate, locale), formatDayMonth(fields.dueDate, locale))}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          {!inlineTitle && <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            {m.taskItem.title}
            <input
              className="field font-normal"
              name="title"
              value={fields.title}
              onChange={(event) =>
                updateTaskDraft(task.id, { title: event.target.value })
              }
              maxLength={TITLE_MAX}
              aria-required="true"
            />
          </label>}

          <TaskSwitch checked={fields.plannedDate === liveToday} disabled={pending} onChange={checked => setTaskToday(task.id, localDate(), checked)}>{m.taskItem.doToday}</TaskSwitch>

          <div className="grid grid-cols-2 gap-3">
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
            <DatePickerField
              name="dueDate"
              label={m.taskItem.dueDate}
              title={m.taskItem.chooseDueDate}
              value={fields.dueDate}
              today={today}
              loadCounts={loadMonthCountsClient}
              onChange={(next) => updateTaskDraft(task.id, { dueDate: next })}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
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
                    durationMinutes:
                      val && !fields.durationMinutes ? "30" : fields.durationMinutes,
                  });
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              {m.taskItem.duration}
              <select
                className="field font-normal"
                name="durationMinutes"
                value={fields.durationMinutes}
                onChange={(event) =>
                  updateTaskDraft(task.id, { durationMinutes: event.target.value })
                }
              >
                <option value="">{m.taskItem.notSet}</option>
                <option value="15">{m.taskItem.quarterHour}</option>
                <option value="30">{m.taskItem.halfHour}</option>
                <option value="45">{m.taskItem.threeQuarterHour}</option>
                <option value="60">{m.taskItem.oneHour}</option>
                <option value="90">{m.taskItem.hourAndHalf}</option>
                <option value="120">{m.taskItem.twoHours}</option>
                <option value="180">{m.taskItem.threeHours}</option>
              </select>
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 items-end gap-3">
            <TravelSelect value={fields.travelMinutes} stored={baseline.travelMinutes} onChange={(travelMinutes) => updateTaskDraft(task.id, { travelMinutes })} />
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
          </div>

          <label className="flex flex-1 flex-col gap-1 text-sm font-semibold text-ink">
            {m.taskItem.notes}
            <textarea
              className="field min-h-28 flex-1 font-normal"
              name="notes"
              rows={4}
              value={fields.notes}
              onChange={(event) =>
                updateTaskDraft(task.id, { notes: event.target.value })
              }
              maxLength={NOTES_MAX}
            />
          </label>
        </div>
      </div>

      {error && <ActionAlert error={error} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="button button-primary" disabled={pending}>
            {m.taskItem.saveChanges}
          </button>
          {onCancel && !inlineTitle && (
            <button
              type="button"
              className="button button-quiet"
              disabled={pending}
              onClick={() => {
                closeDraft(key);
                onCancel();
              }}
            >
              {m.taskItem.close}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

export function TaskItem({ task, today, actions }: { task: Task; today: string; actions?: React.ReactNode }) {
  const m = useMessages();
  const locale = useLocale();
  const { notify } = useUndo();
  const { drafts, openTask, closeDraft, registerMounted, updateTaskDraft } = useDraftStore();
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const key = taskDraftKey(task.id);
  const editing = Boolean(drafts[key]);

  const [error, setError] = useState<TaskError | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => registerMounted(key), [registerMounted, key]);

  function closeEditor() {
    closeDraft(key);
    requestAnimationFrame(() => openButtonRef.current?.focus());
  }

  const done = task.completedAt !== null;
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

  return (
    <SwipeRow editing={editing} id={task.id} title={task.title} kind="task" className={pending ? "opacity-60" : undefined}>
      <div className="flex items-start gap-2 px-2 py-2">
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
        {editing && drafts[key]?.kind === "task" ? (
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <textarea autoFocus aria-label={m.taskItem.title} name="title" rows={1} maxLength={TITLE_MAX} value={drafts[key].fields.title} onChange={(event) => updateTaskDraft(task.id, { title: event.target.value })} className="touch-pan-y min-h-11 min-w-0 flex-1 resize-none rounded border border-line bg-surface px-2 py-1.5 text-base font-medium text-ink [field-sizing:content]" />
            <button type="button" className="button button-quiet h-[44px] min-h-[44px] w-[44px] px-0" aria-label={m.taskItem.close} onClick={closeEditor}><svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>
          </div>
        ) : (
        <button ref={openButtonRef} type="button" className="min-h-11 min-w-0 flex-1 cursor-pointer py-1.5 text-left" aria-expanded={false} onClick={() => { setError(null); openTask(task, today); }}>
          <span className={`block wrap-anywhere text-base font-medium ${done ? "text-muted line-through" : "text-ink"}`}>{task.title}</span>
          {((task.plannedDate && task.plannedDate !== today) ||
            task.startTime ||
            task.durationMinutes ||
            task.dueDate || task.categoryId) && (
            <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted tabular-nums">
              {task.plannedDate && task.plannedDate !== today && (
                <span>
                  <span className="sr-only">{m.taskItem.plannedLabel(formatShortTaskDate(task.plannedDate, today, locale))}</span>
                  <span aria-hidden="true">{formatShortTaskDate(task.plannedDate, today, locale)}</span>
                </span>
              )}
              <CategoryLabel categoryId={task.categoryId} />
              {task.startTime && <span>{formatTime(task.startTime, locale)}</span>}
              {task.durationMinutes ? <span>{formatDuration(task.durationMinutes, locale)}</span> : null}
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
          )}
        </button>)}
      </div>

      {error?.source === "row" && <ActionAlert error={error} className="mx-3 mb-3" />}
      {actions}

      {editing && (
        <TaskEditorForm
          task={task}
          inlineTitle
          today={today}
          onSaved={() => closeDraft(key)}
          onDeleted={() => closeDraft(key)}
          onCancel={closeEditor}
        />
      )}
    </SwipeRow>
  );
}
