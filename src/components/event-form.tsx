"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { addEvent, deleteEvent, restoreEvent, updateEvent } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { DatePickerField } from "@/components/date-picker";
import {
  eventDraftKey,
  initialEventFields,
  type EventDraftFields,
  useDraftStore,
} from "@/components/draft-store";
import { useUndo } from "@/components/undo-toast";
import type { EventRow } from "@/db/schema";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { buildEventUpdateFields, eventSnapshotFromItem } from "@/lib/timeline";
import { ACTION_ERROR, callTaskAction, TITLE_MAX } from "@/lib/tasks";
import { computeLeaveTime } from "@/lib/ui-dates";

const TRAVEL_PRESETS = [0, 15, 30, 40, 60];

export function EventForm({
  event,
  initialDate,
  today,
  onDone,
  onCancel,
}: {
  event?: EventRow;
  initialDate: string;
  today: string;
  onDone?: () => void;
  onCancel?: () => void;
}) {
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
    title: "",
    location: "",
    date: initialDate,
    startTime: "09:00",
    durationMinutes: "60",
    travelMinutes: "0",
    remindMinutes: "15",
    repeatsWeekly: false,
    repeatUntil: null,
  }));

  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();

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
          event
            ? `Đã cập nhật lịch hẹn "${fields.title.trim()}".`
            : `Đã thêm lịch hẹn "${fields.title.trim()}".`,
        );
        onDone?.();
      } finally {
        releaseFlight(key);
      }
    });
  }

  function handleDelete() {
    if (!event || !acquireFlight(key)) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(
          () => deleteEvent(event.id),
          ACTION_ERROR.delete,
        );
        if (!result.ok) {
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
          });
          return;
        }
        closeDraft(key);
        onDone?.();
        notify(`Đã xóa lịch hẹn "${event.title}".`, async () => {
          const restored = await callTaskAction(
            () => restoreEvent(event.id),
            ACTION_ERROR.update,
          );
          if (!restored.ok) notify(restored.error);
        });
      } finally {
        releaseFlight(key);
      }
    });
  }

  return (
    <form
      data-editor-open="true"
      className="flex flex-col gap-4 border-t border-line bg-bg px-3 py-4 sm:px-4"
      noValidate
      onSubmit={handleSubmit}
    >
      {isEditing && event?.repeatsWeekly && (
        <p className="rounded border border-warn-line bg-warn-bg px-3 py-2 text-sm text-warn-ink">
          Sửa lịch lặp này sẽ áp dụng cho toàn bộ chuỗi buổi hẹn.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Tên lịch hẹn
            <input
              className="field font-normal"
              name="title"
              value={fields.title}
              onChange={(e) => patchFields({ title: e.target.value })}
              maxLength={TITLE_MAX}
              placeholder="Ví dụ: Họp với khách hàng"
              aria-required="true"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <DatePickerField
              name="date"
              label="Ngày"
              title="Chọn ngày hẹn"
              value={fields.date}
              today={today}
              allowClear={false}
              loadCounts={loadMonthCountsClient}
              onChange={(next) => patchFields({ date: next })}
            />
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              Giờ bắt đầu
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
              Thời lượng (phút)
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
              Nhắc trước (phút)
              <input
                className="field font-normal"
                name="remindMinutes"
                type="number"
                min={0}
                max={1440}
                step={5}
                inputMode="numeric"
                placeholder="Không nhắc"
                value={fields.remindMinutes}
                onChange={(e) => patchFields({ remindMinutes: e.target.value })}
              />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Địa điểm (không bắt buộc)
            <input
              className="field font-normal"
              name="location"
              value={fields.location}
              onChange={(e) => patchFields({ location: e.target.value })}
              maxLength={500}
              placeholder="Ví dụ: Văn phòng Quận 1"
            />
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold text-ink">Thời gian di chuyển (phút)</legend>
            <div className="flex flex-wrap gap-2">
              {TRAVEL_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={travelNum === m}
                  onClick={() => patchFields({ travelMinutes: String(m) })}
                  className={`min-h-11 cursor-pointer rounded border px-3 text-sm font-medium ${
                    travelNum === m
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-surface text-ink hover:bg-surface-2"
                  }`}
                >
                  {m === 0 ? "Không đi" : `${m}p`}
                </button>
              ))}
              <input
                aria-label="Số phút di chuyển tùy chỉnh"
                className="field w-24 font-normal"
                type="number"
                min={0}
                max={720}
                inputMode="numeric"
                value={fields.travelMinutes}
                onChange={(e) => patchFields({ travelMinutes: e.target.value })}
              />
            </div>
          </fieldset>

          {leave && (
            <div className="flex items-baseline justify-between border-t-2 border-b border-rule border-b-line bg-surface-2 px-3 py-2">
              <span className="text-sm font-medium text-muted">Giờ xuất phát</span>
              <strong className="text-xl font-extrabold text-ink tabular-nums">
                {leave.time}
                {leave.previousDay && (
                  <span className="ml-1 text-xs font-medium text-muted">(hôm trước)</span>
                )}
              </strong>
            </div>
          )}

          <div className="flex flex-col gap-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                className="size-5 accent-ink"
                checked={fields.repeatsWeekly}
                onChange={(e) => patchFields({ repeatsWeekly: e.target.checked })}
              />
              Lặp hằng tuần
            </label>
            {fields.repeatsWeekly && (
              <DatePickerField
                name="repeatUntil"
                label="Lặp đến ngày (không bắt buộc)"
                title="Chọn ngày kết thúc lặp"
                value={fields.repeatUntil}
                today={today}
                loadCounts={loadMonthCountsClient}
                onChange={(next) => patchFields({ repeatUntil: next })}
              />
            )}
          </div>
        </div>
      </div>

      {error && <ActionAlert error={error} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="button button-primary" disabled={pending}>
            {isEditing ? "Lưu lịch hẹn" : "Thêm lịch hẹn"}
          </button>
          {onCancel && (
            <button
              type="button"
              className="button button-quiet"
              disabled={pending}
              onClick={() => {
                if (event) closeDraft(key);
                onCancel();
              }}
            >
              Hủy
            </button>
          )}
        </div>
        {isEditing && (
          <button
            type="button"
            className="button button-danger"
            disabled={pending}
            onClick={handleDelete}
          >
            Xóa lịch hẹn
          </button>
        )}
      </div>
    </form>
  );
}
