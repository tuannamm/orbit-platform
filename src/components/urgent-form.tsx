"use client";

import { formatTime } from "@/lib/i18n/format";
import { useMessages, useLocale } from "@/lib/i18n/provider";

import { CategoryPicker } from "@/components/category-picker";
import { EstimateSelect, isEstimateErrorKey } from "@/components/estimate-select";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ActionAlert,
  type InlineError,
  withReminderWarning,
} from "@/components/action-alert";
import {
  raceWithTimeout,
  type UrgentActions,
  type UrgentInput,
  type UrgentPreview,
} from "@/components/review-contract";
import { useUndo } from "@/components/undo-toast";
import { ACTION_ERROR, callTaskAction, parseTaskEstimate, TASK_ESTIMATE_DEFAULT, TITLE_MAX, ValidationError } from "@/lib/tasks";

type DisplaceChoice = "leave" | "tomorrow" | "inbox";

function WarningIcon() {
  return (
    <svg
      className="mt-0.5 size-5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

export function UrgentForm({
  actions,
  onDone,
}: {
  actions: UrgentActions;
  onDone?: () => void;
}) {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const { notify } = useUndo();

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const draftIdRef = useRef("");
  const attemptedRef = useRef<UrgentInput | null>(null);
  const laterDraftRef = useRef<{ id: string; title: string; duration: string; categoryId: string | null } | null>(null);
  const inFlightRef = useRef(false);

  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState(String(TASK_ESTIMATE_DEFAULT));
  const [mode, setMode] = useState<"now" | "later">("now");
  const [preview, setPreview] = useState<UrgentPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, DisplaceChoice>>({});
  const [error, setError] = useState<InlineError | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState(false);
  const estimateError = error && isEstimateErrorKey(error.message) ? m.errors[error.message] : null;
  const formError = error && !isEstimateErrorKey(error.message) ? error : null;

  useEffect(() => {
    titleInputRef.current?.focus();
  }, []);

  function checkEstimate(): number | null {
    try {
      return parseTaskEstimate(duration);
    } catch (err) {
      setError({
        message: err instanceof ValidationError ? err.key : "estimateInvalid",
        unauthenticated: false,
      });
      return null;
    }
  }

  function showError(result: { error: string; code: string }) {
    setError({
      message: result.error,
      unauthenticated: result.code === "unauthenticated",
    });
  }

  function handlePreview() {
    if (inFlightRef.current) return;
    if (!title.trim()) {
      setError({ message: "titleRequired", unauthenticated: false });
      titleInputRef.current?.focus();
      return;
    }
    const mins = checkEstimate();
    if (mins === null) return;
    inFlightRef.current = true;
    setPending(true);
    setError(null);
    void (async () => {
      try {
        const raced = await raceWithTimeout(
          callTaskAction(() => actions.previewUrgent(mins), ACTION_ERROR.save),
        );
        if (raced.timedOut) {
          setError({ message: m.reviewContract.timeout, unauthenticated: false });
          return;
        }
        const result = raced.value;
        if (!result.ok) {
          showError(result);
          return;
        }
        setPreview(result.data);
        setChoices({});
      } finally {
        inFlightRef.current = false;
        setPending(false);
      }
    })();
  }

  function handleSaveLater() {
    if (inFlightRef.current) return;
    if (!title.trim()) {
      setError({ message: "titleRequired", unauthenticated: false });
      titleInputRef.current?.focus();
      return;
    }
    if (!laterDraftRef.current && checkEstimate() === null) return;
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID();
    const draft = laterDraftRef.current ?? { id: draftIdRef.current, title, duration, categoryId };
    const form = new FormData();
    form.set("urgent", "true");
    form.set("categoryId", draft.categoryId ?? "");
    form.set("id", draft.id);
    form.set("title", draft.title);
    form.set("durationMinutes", draft.duration);
    inFlightRef.current = true;
    setPending(true);
    setError(null);

    void (async () => {
      try {
        let raced;
        try {
          raced = await raceWithTimeout(actions.addTask(form));
        } catch {
          laterDraftRef.current = draft;
          setUncertain(true);
          setError({
            message: m.urgentForm.noResult,
            unauthenticated: false,
          });
          return;
        }
        if (raced.timedOut) {
          laterDraftRef.current = draft;
          setUncertain(true);
          setError({
            message: m.urgentForm.timeoutRetry(m.reviewContract.timeout),
            unauthenticated: false,
          });
          return;
        }
        const result = raced.value;
        if (!result.ok) {
          laterDraftRef.current = null;
          setUncertain(false);
          showError(result);
          return;
        }
        laterDraftRef.current = null;
        setUncertain(false);
        notify(
          withReminderWarning(m.urgentForm.savedToInbox(draft.title.trim()), result.reminderWarning, m.actionAlert.reminderWarning),
        );
        draftIdRef.current = "";
        setCategoryId(null);
        setTitle("");
        setDuration(String(TASK_ESTIMATE_DEFAULT));
        router.refresh();
        onDone?.();
      } finally {
        inFlightRef.current = false;
        setPending(false);
      }
    })();
  }

  function handleSaveNow() {
    if (inFlightRef.current) return;
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID();
    const input: UrgentInput = attemptedRef.current ?? {
      id: draftIdRef.current,
      title,
      categoryId,
      durationMinutes: Number(duration),
      displaced: Object.entries(choices).flatMap(([taskId, to]) =>
        to === "leave" ? [] : [{ id: taskId, to }],
      ),
    };
    inFlightRef.current = true;
    setPending(true);
    setError(null);

    void (async () => {
      try {
        let raced;
        try {
          raced = await raceWithTimeout(actions.addUrgent(input));
        } catch {
          attemptedRef.current = input;
          setUncertain(true);
          setError({
            message: m.urgentForm.noResult,
            unauthenticated: false,
          });
          return;
        }
        if (raced.timedOut) {
          attemptedRef.current = input;
          setUncertain(true);
          setError({
            message: m.urgentForm.timeoutRetry(m.reviewContract.timeout),
            unauthenticated: false,
          });
          return;
        }
        const result = raced.value;
        if (!result.ok) {
          attemptedRef.current = null;
          setUncertain(false);
          // Rebuild preview when the underlying tasks changed on another device (F4).
          if (result.code === "invalid" && ["taskChanged", "taskReload", "undoStale"].includes(result.error)) {
            setPreview(null);
            setChoices({});
          }
          showError(result);
          return;
        }
        attemptedRef.current = null;
        setUncertain(false);
        if (result.data.undo) {
          const undoToken = result.data.undo;
          notify(
            withReminderWarning(m.urgentForm.added(input.title.trim()), result.reminderWarning, m.actionAlert.reminderWarning),
            async () => {
              const undone = await callTaskAction(
                () => actions.undoUrgent(undoToken),
                ACTION_ERROR.update,
              );
              if (!undone.ok) {
                notify(undone.error, undefined, {
                  unauthenticated: undone.code === "unauthenticated",
                });
              } else {
                if (undone.reminderWarning) notify(m.actionAlert.reminderWarning);
                router.refresh();
              }
            },
          );
        } else {
          notify(
            withReminderWarning(m.urgentForm.saved(input.title.trim()), result.reminderWarning, m.actionAlert.reminderWarning),
          );
        }
        draftIdRef.current = "";
        setCategoryId(null);
        setTitle("");
        setDuration(String(TASK_ESTIMATE_DEFAULT));
        setPreview(null);
        setChoices({});
        router.refresh();
        onDone?.();
      } finally {
        inFlightRef.current = false;
        setPending(false);
      }
    })();
  }

  const clashingTasks = preview
    ? preview.overlapping
        .filter((item) => item.kind === "task")
        .map((item) => ({
          id: item.id,
          title: item.title,
          time: formatTime(item.startTime, locale),
        }))
    : [];

  const otherTasks = preview
    ? preview.others
        .filter((task) => !clashingTasks.some((clash) => clash.id === task.id))
        .map((task) => ({
          id: task.id,
          title: task.title,
          time: task.startTime ? formatTime(task.startTime, locale) : null,
        }))
    : [];

  function renderTaskRow(task: { id: string; title: string; time: string | null }, clashes: boolean) {
    const selected = choices[task.id] ?? "leave";
    return (
      <li
        key={task.id}
        className={`flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center sm:justify-between ${
          clashes ? "bg-warn-bg/60" : ""
        }`}
      >
        <div className="min-w-0">
          <p className="wrap-anywhere text-sm font-semibold text-ink">
            {task.time && <span className="mr-2 font-bold tabular-nums">{task.time}</span>}
            {task.title}
          </p>
        </div>
        <div
          className="flex shrink-0 flex-wrap gap-1"
          role="group"
          aria-label={m.urgentForm.chooseTaskAction(task.title)}
        >
          {(
            [
              ["tomorrow", m.urgentForm.tomorrow],
              ["inbox", m.labels.inbox],
              ["leave", m.urgentForm.keep],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={selected === value}
              onClick={() => setChoices((current) => ({ ...current, [task.id]: value }))}
              className={`min-h-11 cursor-pointer rounded border px-3 text-xs font-semibold ${
                selected === value
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-surface text-ink hover:bg-surface-2"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </li>
    );
  }

  return (
    <section className="mx-auto max-w-2xl space-y-4" aria-labelledby="urgent-title">
      <header className="border-b border-line pb-2">
        <h1 id="urgent-title" className="text-2xl font-semibold tracking-tight text-ink">
          {m.urgentForm.title}
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          {m.urgentForm.intro}
        </p>
      </header>

      <CategoryPicker value={categoryId} onChange={setCategoryId} disabled={pending} />
      {formError && <ActionAlert error={formError} />}

      <div className="space-y-4 rounded-xl border border-line bg-surface p-3.5 sm:p-5">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          {m.urgentForm.taskTitle}
          <input
            ref={titleInputRef}
            className="field font-normal"
            maxLength={TITLE_MAX}
            placeholder={m.urgentForm.titlePlaceholder}
            value={title}
            disabled={pending || uncertain}
            onChange={(e) => {
              setTitle(e.target.value);
              setPreview(null);
              setError((cur) => (cur?.unauthenticated ? cur : null));
            }}
          />
        </label>

        <EstimateSelect
          value={duration}
          disabled={pending || uncertain}
          error={estimateError}
          onChange={(next) => {
            setDuration(next);
            setPreview(null);
            setError((cur) => (cur?.unauthenticated ? cur : null));
          }}
        />

        {!preview && (
          <fieldset className="flex flex-col gap-2" disabled={pending || uncertain}>
            <legend className="text-sm font-semibold text-ink">{m.urgentForm.chooseMode}</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex min-h-14 cursor-pointer items-start gap-3 rounded border p-3 ${
                  mode === "now" ? "border-accent bg-ok-bg/50" : "border-line bg-surface"
                }`}
              >
                <input
                  type="radio"
                  name="urgent-mode"
                  className="mt-1 size-4 accent-accent"
                  checked={mode === "now"}
                  onChange={() => setMode("now")}
                />
                <span>
                  <strong className="block text-sm text-ink">{m.urgentForm.doNow}</strong>
                  <span className="block text-xs text-muted">
                    {m.urgentForm.doNowHint}
                  </span>
                </span>
              </label>

              <label
                className={`flex min-h-14 cursor-pointer items-start gap-3 rounded border p-3 ${
                  mode === "later" ? "border-accent bg-ok-bg/50" : "border-line bg-surface"
                }`}
              >
                <input
                  type="radio"
                  name="urgent-mode"
                  className="mt-1 size-4 accent-accent"
                  checked={mode === "later"}
                  onChange={() => setMode("later")}
                />
                <span>
                  <strong className="block text-sm text-ink">{m.urgentForm.later}</strong>
                  <span className="block text-xs text-muted">
                    {m.urgentForm.laterHint}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>
        )}

        {!preview && (
          <div className="flex flex-wrap gap-2">
            {mode === "now" ? (
              <button
                type="button"
                className="button button-primary"
                disabled={pending}
                onClick={handlePreview}
              >
                {pending ? m.urgentForm.checking : m.urgentForm.preview}
              </button>
            ) : (
              <button
                type="button"
                className="button button-primary"
                disabled={pending}
                onClick={handleSaveLater}
              >
                {uncertain ? m.urgentForm.retry : pending ? m.urgentForm.saving : m.urgentForm.saveToInbox}
              </button>
            )}
          </div>
        )}

        {preview && (
          <div className="space-y-3 border-t border-line pt-3">
            <p className="text-xs text-muted tabular-nums sm:text-sm">
              {m.common.expectedStart(formatTime(preview.startTime, locale))}
            </p>

            {preview.events.length > 0 && (
              <section className="rounded-xl border border-warn-line bg-warn-bg p-2.5 text-warn-ink">
                <div className="flex items-start gap-2">
                  <WarningIcon />
                  <h2 className="text-xs font-bold sm:text-sm">{m.urgentForm.overlappingAppointments}</h2>
                </div>
                <ul className="mt-1 space-y-0.5 text-xs tabular-nums sm:text-sm">
                  {preview.events.map((event) => (
                    <li key={event.id} className="wrap-anywhere">
                      {formatTime(event.startTime, locale)} {event.title}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {clashingTasks.length > 0 && (
              <fieldset disabled={pending || uncertain}>
                <legend className="text-sm font-bold text-ink">
                  {m.urgentForm.chooseTasksToMove}
                </legend>
                <ul className="mt-1.5 divide-y divide-line border-t border-b border-line bg-bg">
                  {clashingTasks.map((task) => renderTaskRow(task, true))}
                </ul>
              </fieldset>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="button button-primary"
                disabled={pending}
                onClick={handleSaveNow}
              >
                {uncertain ? m.urgentForm.retry : pending ? m.urgentForm.saving : m.urgentForm.save}
              </button>
              {!uncertain && (
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={pending}
                  onClick={() => setPreview(null)}
                >
                  {m.urgentForm.back}
                </button>
              )}
            </div>

            {otherTasks.length > 0 && (
              <details className="rounded border border-line bg-bg px-3 py-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium text-muted hover:text-ink">
                  <span>{m.common.moreTasks(otherTasks.length)}</span>
                  <span className="text-xs text-quiet">{m.urgentForm.expand}</span>
                </summary>
                <ul className="mb-2 divide-y divide-line border-t border-line bg-surface">
                  {otherTasks.map((task) => renderTaskRow(task, false))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
