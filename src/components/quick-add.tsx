"use client";

import { useMessages, useLocale } from "@/lib/i18n/provider";

import { CategoryPicker } from "@/components/category-picker";
import { useEffect, useRef, useState, useTransition } from "react";
import { addTask } from "@/app/actions";
import {
  ActionAlert,
  type InlineError,
  withReminderWarning,
} from "@/components/action-alert";
import { DatePickerField } from "@/components/date-picker";
import { useUndo } from "@/components/undo-toast";
import { usePathname } from "next/navigation";
import { useDraftStore } from "@/components/draft-store";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { ACTION_ERROR, callTaskAction, localDate, TITLE_MAX } from "@/lib/tasks";
import { formatCompactDate, formatDuration, formatTime } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/locale";

function formatQuickSummary(
  plannedDate: string | null,
  startTime: string,
  durationMinutes: string,
  today: string,
  locale: Locale,
): string {
  const parts: string[] = [];
  if (plannedDate) {
    parts.push(formatCompactDate(plannedDate, locale, today));
  }
  if (startTime) parts.push(formatTime(startTime, locale));
  if (durationMinutes) {
    const num = Number(durationMinutes);
    if (Number.isFinite(num) && num > 0) parts.push(formatDuration(num, locale));
  }
  return parts.join(", ");
}

export function QuickAdd({ today }: { today: string }) {
  const m = useMessages();
  const locale = useLocale();
  const { acquireFlight, releaseFlight } = useDraftStore();
  const { notify } = useUndo();
  const pathname = usePathname();
  const draftIdRef = useRef<string>("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [plannedDate, setPlannedDate] = useState<string | null>(null);
  const [startTime, setStartTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();

  // Live snapshot ref so delayed async responses never read stale closure values.
  const latestRef = useRef({ title, plannedDate, startTime, durationMinutes });
  useEffect(() => {
    latestRef.current = { title, plannedDate, startTime, durationMinutes };
  }, [title, plannedDate, startTime, durationMinutes]);

  const hasSchedule = Boolean(plannedDate || startTime || durationMinutes);
  const summaryText = hasSchedule
    ? formatQuickSummary(plannedDate, startTime, durationMinutes, today, locale)
    : "";

  function clearSchedule() {
    setPlannedDate(null);
    setStartTime("");
    setDurationMinutes("");
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!acquireFlight("quick-add")) return;
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID();

    const submitted = { title, plannedDate, startTime, durationMinutes };
    const form = new FormData(event.currentTarget);
    form.set("categoryId", categoryId ?? "");
    form.set("id", draftIdRef.current);
    form.set("plannedDate", submitted.plannedDate ?? "");
    form.set("startTime", submitted.startTime);
    form.set("durationMinutes", submitted.durationMinutes);
    setError(null);

    startTransition(async () => {
      try {
        const result = await callTaskAction(() => addTask(form), ACTION_ERROR.save);
        if (!result.ok) {
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
          });
          return;
        }
        setCategoryId(null);
        draftIdRef.current = crypto.randomUUID();
        const cur = latestRef.current;
        const detailsUnchanged =
          cur.plannedDate === submitted.plannedDate &&
          cur.startTime === submitted.startTime &&
          cur.durationMinutes === submitted.durationMinutes;

        if (cur.title === submitted.title) setTitle("");
        if (cur.plannedDate === submitted.plannedDate) setPlannedDate(null);
        if (cur.startTime === submitted.startTime) setStartTime("");
        if (cur.durationMinutes === submitted.durationMinutes) setDurationMinutes("");
        if (detailsUnchanged) setExpanded(false);
        notify(withReminderWarning(submitted.plannedDate ? m.quickAdd.taskAdded : m.quickAdd.savedToInbox, result.reminderWarning, m.actionAlert.reminderWarning));
      } finally {
        releaseFlight("quick-add");
      }
    });
  }

  if (pathname === "/settings" || pathname === "/projects" || pathname.startsWith("/projects/")) return null;

  return (
    <form noValidate data-quick-add="true" onSubmit={handleSubmit} className={pathname === "/calendar" ? "hidden space-y-2 min-[960px]:block" : "space-y-2"}>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            className="field pr-12"
            name="title"
            aria-label={m.quickAdd.titleLabel}
            placeholder={m.quickAdd.titlePlaceholder}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TITLE_MAX}
            autoComplete="off"
            aria-required="true"
          />
          <button
            type="button"
            aria-label={m.quickAdd.addDateTime}
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className={`absolute top-0 right-0 flex size-11 cursor-pointer items-center justify-center rounded-lg transition-colors hover:text-ink ${
              expanded || hasSchedule ? "text-accent" : "text-muted"
            }`}
          >
            <svg
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <line x1="8" y1="3" x2="8" y2="7" />
              <line x1="16" y1="3" x2="16" y2="7" />
              <line x1="3" y1="10" x2="21" y2="10" />
            </svg>
          </button>
        </div>
        <button type="submit" className="button button-primary" disabled={pending}>
          {m.quickAdd.save}
        </button>
      </div>

      {!expanded && summaryText && (
        <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted tabular-nums">
          <span>{summaryText}</span>
          <button
            type="button"
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-2 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
            onClick={clearSchedule}
          >
            {m.quickAdd.clearDateTime}
          </button>
        </div>
      )}

      {expanded && (
        <div className="grid gap-3 rounded-xl border border-line bg-surface p-3 sm:grid-cols-3">
          <DatePickerField
            name="plannedDate"
            label={m.quickAdd.plannedDay}
            title={m.quickAdd.choosePlannedDay}
            value={plannedDate}
            today={today}
            loadCounts={loadMonthCountsClient}
            onChange={(next) => {
              setPlannedDate(next);
              if (!next) setStartTime("");
            }}
          />
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            {m.quickAdd.startTime}
            <input
              className="field font-normal"
              name="startTime"
              type="time"
              value={startTime}
              onChange={(event) => {
                const val = event.target.value;
                setStartTime(val);
                if (val && !plannedDate) setPlannedDate(localDate());
                if (val && !durationMinutes) setDurationMinutes("30");
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            {m.quickAdd.estimatedDuration}
            <select
              className="field font-normal"
              name="durationMinutes"
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(event.target.value)}
            >
              <option value="">{m.quickAdd.notSet}</option>
              <option value="15">{m.quickAdd.quarterHour}</option>
              <option value="30">{m.quickAdd.halfHour}</option>
              <option value="45">{m.quickAdd.threeQuarterHour}</option>
              <option value="60">{m.quickAdd.oneHour}</option>
              <option value="90">{m.quickAdd.hourAndHalf}</option>
              <option value="120">{m.quickAdd.twoHours}</option>
            </select>
          </label>
        </div>
      )}

      {(title.trim() || categoryId || expanded) && <CategoryPicker value={categoryId} onChange={setCategoryId} disabled={pending} />}
      {error && <ActionAlert error={error} />}
    </form>
  );
}
