"use client";

import { useMessages } from "@/lib/i18n/provider";

import { CategoryPicker } from "@/components/category-picker";
import { useEffect, useRef, useState, useTransition } from "react";
import { addEvent, updateEvent } from "@/app/actions";
import {
  ActionAlert,
  type InlineError,
  withReminderWarning,
} from "@/components/action-alert";
import { DatePickerField } from "@/components/date-picker";
import {
  eventDraftKey,
  initialEventFields,
  type EventDraftFields,
  useDraftStore,
} from "@/components/draft-store";
import { TravelSelect } from "@/components/travel-select";
import { useCloseOnOutside } from "@/components/use-close-on-outside";
import { useUndo } from "@/components/undo-toast";
import type { EventRow } from "@/db/schema";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { buildEventUpdateFields, eventSnapshotFromItem } from "@/lib/timeline";
import { ACTION_ERROR, callTaskAction, TITLE_MAX } from "@/lib/tasks";
import { computeLeaveTime } from "@/lib/ui-dates";

export function EventForm({
  event,
  initialDate,
  initialStartTime,
  today,
  onDone,
  onCancel,
  inlineTitle = false,
}: {
  event?: EventRow;
  initialDate: string;
  initialStartTime?: string;
  today: string;
  onDone?: () => void;
  onCancel?: () => void;
  inlineTitle?: boolean;
}) {
  const m = useMessages();
  const { notify } = useUndo();
  const {
    drafts,
    openEvent,
    updateEventDraft,
    closeDraft,
    acquireFlight,
    releaseFlight,
  } = useDraftStore();

  const isEditing = Boolean(event);
  const key = event ? eventDraftKey(event.id) : "event:new";
  const stored = event ? drafts[key] : undefined;
  const draftIdRef = useRef<string>("");

  const [localFields, setLocalFields] = useState<EventDraftFields>(() => ({
    categoryId: null,
    title: "",
    location: "",
    date: initialDate,
    startTime: initialStartTime ?? "09:00",
    durationMinutes: "60",
    travelMinutes: "0",
    remindMinutes: "15",
    repeatsWeekly: false,
    repeatUntil: null,
  }));

  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useCloseOnOutside(isEditing);

  useEffect(() => {
    if (event && !stored) openEvent(event, initialDate, today);
  }, [event, stored, openEvent, initialDate, today]);

  // Always diff against the event captured when the draft was opened, not a freshly fetched prop after remount.
  const baselineEvent =
    event && stored && stored.kind === "event" ? stored.item : event;
  const baselineInitialDate =
    event && stored && stored.kind === "event" ? stored.initialDate : initialDate;
  const fields =
    event && stored && stored.kind === "event"
      ? stored.fields
      : event
        ? initialEventFields(event, initialDate)
        : localFields;

  function patchFields(patch: Partial<EventDraftFields>) {
    if (event) updateEventDraft(event.id, patch);
    else setLocalFields((prev) => ({ ...prev, ...patch }));
  }

  const travelNum = Math.max(0, Number.parseInt(fields.travelMinutes || "0", 10) || 0);
  const leave = computeLeaveTime(fields.startTime, travelNum);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!acquireFlight(key)) return;

    const form = new FormData();
    const nextDate = fields.date ?? "";
    const nextRepeats = fields.repeatsWeekly ? "true" : "";
    const nextRepeatUntil = fields.repeatsWeekly ? (fields.repeatUntil ?? "") : "";
    const nextTravel = String(travelNum);

    if (baselineEvent) {
      const changedEntries = buildEventUpdateFields(
        eventSnapshotFromItem(baselineEvent, baselineInitialDate),
        {
          title: fields.title,
          location: fields.location,
          date: nextDate,
          startTime: fields.startTime,
          durationMinutes: fields.durationMinutes,
          travelMinutes: nextTravel,
          remindMinutes: fields.remindMinutes,
          repeatsWeekly: nextRepeats,
          repeatUntil: nextRepeatUntil,
        },
      );
      if (fields.categoryId !== baselineEvent.categoryId) changedEntries.push(["categoryId", fields.categoryId ?? ""]);
      if (changedEntries.length === 0) {
        releaseFlight(key);
        closeDraft(key);
        onDone?.();
        return;
      }
      for (const [fieldKey, value] of changedEntries) {
        form.set(fieldKey, value);
      }
    } else {
      if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID();
      form.set("id", draftIdRef.current);
      form.set("categoryId", fields.categoryId ?? "");
      form.set("title", fields.title);
      form.set("location", fields.location);
      form.set("date", nextDate);
      form.set("startTime", fields.startTime);
      form.set("durationMinutes", fields.durationMinutes);
      form.set("travelMinutes", nextTravel);
      form.set("remindMinutes", fields.remindMinutes);
      form.set("repeatsWeekly", nextRepeats);
      form.set("repeatUntil", nextRepeatUntil);
    }

    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(
          () => (event ? updateEvent(event.id, form) : addEvent(form)),
          ACTION_ERROR.save,
        );
        if (!result.ok) {
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
          });
          return;
        }
        if (event) closeDraft(key);
        else draftIdRef.current = crypto.randomUUID();
        notify(
          withReminderWarning(
            event
              ? m.eventForm.updated(fields.title.trim())
              : m.eventForm.added(fields.title.trim()),
            result.reminderWarning,
            m.actionAlert.reminderWarning,
          ),
        );
        onDone?.();
      } finally {
        releaseFlight(key);
      }
    });
  }


  return (
    <form
      ref={formRef}
      data-editor-open="true"
      className="flex flex-col gap-4 border-t border-line bg-bg px-3 py-4 sm:px-4"
      noValidate
      onSubmit={handleSubmit}
    >
      {isEditing && event?.repeatsWeekly && (
        <p className="rounded-xl border border-warn-line bg-warn-bg px-3 py-2 text-sm text-warn-ink">

          {m.eventForm.seriesHint}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          {!inlineTitle && <label className="flex flex-col gap-1 text-sm font-semibold text-ink">

            {m.eventForm.title}
            <input
              className="field font-normal"
              name="title"
              value={fields.title}
              onChange={(e) => patchFields({ title: e.target.value })}
              maxLength={TITLE_MAX}
              placeholder={m.eventForm.titlePlaceholder}
              aria-required="true"
            />
          </label>}

          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <DatePickerField
              name="date"
              label={m.eventForm.date}
              title={m.eventForm.chooseDate}
              value={fields.date}
              today={today}
              allowClear={false}
              loadCounts={loadMonthCountsClient}
              onChange={(next) => patchFields({ date: next })}
            />
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">

              {m.eventForm.startTime}
              <input
                className="field font-normal"
                name="startTime"
                type="time"
                value={fields.startTime}
                onChange={(e) => patchFields({ startTime: e.target.value })}
                required
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">

              {m.eventForm.duration}
              <input
                className="field font-normal"
                name="durationMinutes"
                type="number"
                min={1}
                max={1440}
                step={5}
                inputMode="numeric"
                value={fields.durationMinutes}
                onChange={(e) => patchFields({ durationMinutes: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">

              {m.eventForm.remindBefore}
              <input
                className="field font-normal"
                name="remindMinutes"
                type="number"
                min={0}
                max={1440}
                step={5}
                inputMode="numeric"
                placeholder={m.eventForm.noReminder}
                value={fields.remindMinutes}
                onChange={(e) => patchFields({ remindMinutes: e.target.value })}
              />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">

            {m.eventForm.location}
            <input
              className="field font-normal"
              name="location"
              value={fields.location}
              onChange={(e) => patchFields({ location: e.target.value })}
              maxLength={500}
              placeholder={m.eventForm.locationPlaceholder}
            />
          </label>

          <div className="grid grid-cols-2 items-end gap-3">
            <TravelSelect value={fields.travelMinutes} stored={String(baselineEvent?.travelMinutes ?? 0)} onChange={(travelMinutes) => patchFields({ travelMinutes })} />
            {/* Fixed height, so the form does not move when the travel time changes. */}
            <div className="flex h-11 min-w-0 items-center">
              {leave && (
                <p className="text-xs leading-tight text-muted min-[360px]:text-sm">
                  {m.eventForm.leaveTime}{" "}
                  <strong className="font-semibold text-accent tabular-nums">{leave.time}</strong>
                  {leave.previousDay && <> {m.eventForm.previousDay}</>}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                className="size-5 accent-accent"
                checked={fields.repeatsWeekly}
                onChange={(e) => patchFields({ repeatsWeekly: e.target.checked })}
              />

              {m.eventForm.repeatsWeekly}
            </label>
            {fields.repeatsWeekly && (
              <DatePickerField
                name="repeatUntil"
                label={m.eventForm.repeatUntil}
                title={m.eventForm.chooseRepeatUntil}
                value={fields.repeatUntil}
                today={today}
                loadCounts={loadMonthCountsClient}
                onChange={(next) => patchFields({ repeatUntil: next })}
              />
            )}
          </div>
        </div>
      </div>

      <CategoryPicker value={fields.categoryId} onChange={categoryId => patchFields({ categoryId })} disabled={pending} />
      {error && <ActionAlert error={error} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="button button-primary" disabled={pending}>
            {isEditing ? m.eventForm.save : m.eventForm.add}
          </button>
          {onCancel && !inlineTitle && (
            <button
              type="button"
              className="button button-quiet"
              disabled={pending}
              onClick={() => {
                if (event) closeDraft(key);
                onCancel();
              }}
            >
              {isEditing ? m.eventForm.close : m.eventForm.cancel}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
