"use client";

import { EmptyState } from "@/components/empty-state";
import { clock, videoSeconds } from "@/lib/course";

import { OverlapWarning } from "./overlap-warning";
import { DayStats } from "./day-stats";

import { useLocale, useMessages } from "@/lib/i18n/provider";

import Link from "next/link";
import { useProjectChoices } from "./project-store";
import { ProjectLabel } from "./project-label";
import { RepeatMark } from "./repeat-mark";
import { ChecklistMark } from "./checklist";
import { TaskFilesMark } from "./task-files";
import { CategoryLabel } from "@/components/category-label";
import { EstimateInput, isEstimateErrorKey } from "@/components/estimate-input";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Task } from "@/db/schema";
import {
  ActionAlert,
  type InlineError,
  withReminderWarning,
} from "@/components/action-alert";
import { DatePickerDialog } from "@/components/date-picker";
import { DayView } from "@/components/day-view";
import {
  initialTaskFields,
  taskDraftKey,
  useDraftStore,
} from "@/components/draft-store";
import {
  raceWithTimeout,
  type Decision,
  type PlanningData,
  type ReviewActions,
  type ReviewData,
  type TaskUndo,
} from "@/components/review-contract";
import { useUndo } from "@/components/undo-toast";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { decidedStorageKey, readDecidedIds } from "@/components/review-storage";
import { reviewAgeLabel } from "@/lib/review-age";
import { diffDays } from "@/lib/schedule";
import { ACTION_ERROR, callTaskAction, isValidTaskEstimate, localDate, validateTaskEstimate, ValidationError } from "@/lib/tasks";
import { mergeTimelineRows } from "@/lib/timeline";
import { formatDuration, formatHours, formatShortTaskDate } from "@/lib/i18n/format";
import { messagesFor } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/locale";

function currentReviewDay(now = new Date()): string {
  return localDate(new Date(now.getTime() - 3 * 3_600_000));
}

function writeDecidedIds(key: string, ids: string[]): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Storage may be unavailable (private mode or quota); ignore safely.
  }
}

function isCompleteTime(value: string): boolean {
  return value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function FlagIcon() {
  return (
    <svg
      className="size-3.5 shrink-0"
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

function DueDateLabel({
  task,
  today,
  hideOverdueText = false,
}: {
  task: Task;
  today: string;
  hideOverdueText?: boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  if (!task.dueDate) return null;
  const late = task.dueDate < today;
  const ageDays = late ? diffDays(task.dueDate, today) : 0;

  return (
    <span
      className={`inline-flex items-center gap-1 tabular-nums ${
        late ? "font-semibold text-warn-ink" : "text-muted"
      }`}
    >
      <FlagIcon />
      <span className="sr-only">
        {m.reviewFlow.dueDate(formatShortTaskDate(task.dueDate, today, locale), late && !hideOverdueText ? ageDays : 0)}
      </span>
      <span aria-hidden="true">{formatShortTaskDate(task.dueDate, today, locale)}</span>
    </span>
  );
}

function decisionUndoText(decision: Decision, title: string, nextDay: string, today: string, locale: Locale): string {
  const m = messagesFor(locale);
  if (decision.to === "date") {
    if (decision.date === nextDay) return m.reviewFlow.movedToTomorrow(title);
    return m.reviewFlow.movedToDate(formatShortTaskDate(decision.date, today, locale), title);
  }
  if (decision.to === "inbox") return m.reviewFlow.movedToInbox(title);
  if (decision.to === "drop") return m.reviewFlow.dropped(title);
  return m.reviewFlow.markedDone(title);
}

function ReviewTaskRow({
  task,
  reviewDay,
  checked,
  disabled,
  onChange,
}: {
  task: Task;
  reviewDay: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const locale = useLocale();
  const age = reviewAgeLabel(task, reviewDay, locale);
  return (
    <li>
      <label className="flex min-h-14 cursor-pointer items-start gap-3 px-4 py-3 has-checked:bg-surface-2">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 scroll-mb-80"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="min-w-0 flex-1">
          <span className="block wrap-anywhere font-semibold leading-snug text-ink">{task.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted tabular-nums">
            <ProjectLabel projectId={task.projectId} name={task.projectName} />
            <CategoryLabel categoryId={task.categoryId} />
            {task.repeatsWeekly && <RepeatMark />}
            <ChecklistMark items={task.checklist} />
            <TaskFilesMark count={task.fileCount} />
            {task.startTime && <span>{task.startTime.slice(0, 5)}</span>}
            {task.videoSeconds ? clock(task.videoSeconds) : task.durationMinutes ? (
              <span>
                <span className="sr-only">{formatHours(task.durationMinutes, locale, "long")}</span>
                <span aria-hidden="true">{formatHours(task.durationMinutes, locale)}</span>
              </span>
            ) : null}
            <DueDateLabel task={task} today={reviewDay} hideOverdueText={age?.kind === "overdue"} />
            {age && (
              <span className={age.kind === "overdue" ? "font-semibold text-warn-ink" : "text-muted"}>{age.text}</span>
            )}
          </span>
        </span>
      </label>
    </li>
  );
}

export function ReviewFlow({
  userId,
  review,
  planning,
  actions,
  initialNowMs,
}: {
  userId: string;
  review: ReviewData;
  planning: PlanningData;
  actions: ReviewActions;
  initialNowMs: number;
}) {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const { notify } = useUndo();

  const storageKey = decidedStorageKey(userId, review.reviewDay);
  const [decidedIds, setDecidedIds] = useState<string[]>([]);
  const [initialTotal, setInitialTotal] = useState(() => review.tasks.length);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [tearing, setTearing] = useState(false);
  const [error, setError] = useState<(InlineError & { stale?: boolean }) | null>(null);
  const [rolloverNotice, setRolloverNotice] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const inFlightRef = useRef(false);
  const rolloverTimerRef = useRef<number | null>(null);
  const pickerBtnRef = useRef<HTMLButtonElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const doneHeadingRef = useRef<HTMLHeadingElement>(null);
  const step1HeadingRef = useRef<HTMLHeadingElement>(null);
  const step2HeadingRef = useRef<HTMLHeadingElement>(null);
  const step3HeadingRef = useRef<HTMLHeadingElement>(null);
  const focusAfterDecisionRef = useRef(false);
  const focusStepRef = useRef<1 | 2 | 3 | null>(null);

  // Restore same-evening decided ids (e.g. overdue tasks sent to Inbox) without SSR hydration mismatch (F13).
  useEffect(() => {
    queueMicrotask(() => {
      const saved = readDecidedIds(storageKey);
      if (saved.length > 0) {
        setDecidedIds((prev) => Array.from(new Set([...prev, ...saved])));
      }
    });
  }, [storageKey]);

  const tasks = review.tasks;
  const remaining = tasks.filter((task) => !decidedIds.includes(task.id));
  const selected = remaining.filter(task => selectedIds.includes(task.id));
  const projects = useProjectChoices();
  const includesCourse = selected.some(task => projects.some(p => p.course && p.id === task.projectId));
  const effectiveTotal = Math.max(initialTotal, remaining.length + decidedIds.length);
  const remainingCount = remaining.length;
  const processed = effectiveTotal - remainingCount;

  function updateDecidedIds(updater: (ids: string[]) => string[]) {
    setDecidedIds((prev) => {
      const next = updater(prev);
      writeDecidedIds(storageKey, next);
      return next;
    });
  }

  // Keep initialTotal monotonic if server list grows before any decision.
  useEffect(() => {
    if (tasks.length > initialTotal) {
      queueMicrotask(() => setInitialTotal((prev) => Math.max(prev, tasks.length)));
    }
  }, [tasks.length, initialTotal]);

  // Focus the list / closing heading after a decision without jumping scroll on mobile (F2).
  useEffect(() => {
    if (!focusAfterDecisionRef.current || pending || step !== 1) return;
    focusAfterDecisionRef.current = false;
    const target = remainingCount ? selectAllRef.current : doneHeadingRef.current;
    requestAnimationFrame(() => target?.focus({ preventScroll: true }));
  }, [remainingCount, pending, step]);

  // Focus step heading after changing steps (F2).
  useEffect(() => {
    if (focusStepRef.current !== step) return;
    focusStepRef.current = null;
    const target =
      step === 1
        ? step1HeadingRef.current
        : step === 2
          ? step2HeadingRef.current
          : step3HeadingRef.current;
    requestAnimationFrame(() => target?.focus({ preventScroll: true }));
  }, [step]);

  function scheduleReloadOnce() {
    if (rolloverTimerRef.current !== null) return;
    rolloverTimerRef.current = window.setTimeout(() => {
      window.location.reload();
    }, 1500);
  }

  function checkRollover(): boolean {
    if (currentReviewDay() !== review.reviewDay) {
      setRolloverNotice(true);
      setError(null);
      scheduleReloadOnce();
      return true;
    }
    return false;
  }

  useEffect(() => {
    const onCheck = () => {
      if (document.visibilityState === "visible" && currentReviewDay() !== review.reviewDay) {
        setRolloverNotice(true);
        if (rolloverTimerRef.current === null) {
          rolloverTimerRef.current = window.setTimeout(() => {
            window.location.reload();
          }, 1500);
        }
      }
    };
    document.addEventListener("visibilitychange", onCheck);
    window.addEventListener("focus", onCheck);
    const timer = setInterval(onCheck, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onCheck);
      window.removeEventListener("focus", onCheck);
      clearInterval(timer);
      if (rolloverTimerRef.current !== null) {
        window.clearTimeout(rolloverTimerRef.current);
        rolloverTimerRef.current = null;
      }
    };
  }, [review.reviewDay]);

  function goToStep(nextStep: 1 | 2 | 3) {
    focusStepRef.current = nextStep;
    setStep(nextStep);
  }

  function handleDecide(decision: Decision) {
    if (inFlightRef.current || !selected.length) return;
    if (checkRollover()) return;
    inFlightRef.current = true;
    setPending(true);
    setError(null);

    void (async () => {
      const saved: { task: Task; undo: TaskUndo }[] = [];
      let reminderWarning: true | undefined;
      try {
        // Stop at the first failure: saved tasks leave the list, the rest stay selected for a retry.
        for (const task of selected) {
          const raced = await raceWithTimeout(
            callTaskAction(() => actions.decideTask(task.id, decision), ACTION_ERROR.save),
          );
          if (raced.timedOut) {
            setError({ message: m.reviewContract.timeout, unauthenticated: false });
            break;
          }
          const result = raced.value;
          if (!result.ok) {
            setError({
              message: result.error,
              unauthenticated: result.code === "unauthenticated",
              stale: result.code === "invalid",
            });
            break;
          }
          saved.push({ task, undo: result.data.undo });
          reminderWarning ||= result.reminderWarning;
          updateDecidedIds((ids) => (ids.includes(task.id) ? ids : [...ids, task.id]));
          setSelectedIds((ids) => ids.filter((id) => id !== task.id));
        }
        router.refresh();
        if (!saved.length) return;

        const title = saved.length === 1 ? saved[0].task.title : m.reviewFlow.taskCount(saved.length);
        const label = decision.to === "inbox" && saved.some(({ task }) => task.projectId) ? m.reviewFlow.cleared(title)
          : decisionUndoText(decision, title, review.nextDay, review.reviewDay, locale);
        const left = remainingCount - saved.length;
        focusAfterDecisionRef.current = true;
        setAnnouncement(left ? `${label}. ${m.reviewFlow.remaining(left)}.` : m.reviewFlow.allReviewed(label));

        notify(withReminderWarning(label, reminderWarning, m.actionAlert.reminderWarning), async () => {
          let failed: InlineError | null = null;
          let warned = false;
          for (const { task, undo } of saved) {
            const undone = await callTaskAction(() => actions.undoDecision(undo), ACTION_ERROR.update);
            if (!undone.ok) {
              failed = { message: undone.error, unauthenticated: undone.code === "unauthenticated" };
              continue;
            }
            if (undone.reminderWarning) warned = true;
            updateDecidedIds((ids) => ids.filter((id) => id !== task.id));
          }
          if (failed) notify(failed.message, undefined, { unauthenticated: failed.unauthenticated });
          if (warned) notify(m.actionAlert.reminderWarning);
          router.refresh();
        });
      } finally {
        inFlightRef.current = false;
        setPending(false);
      }
    })();
  }

  function handleFinish() {
    if (checkRollover()) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      goToStep(3);
      return;
    }
    setTearing(true);
    window.setTimeout(() => {
      goToStep(3);
      setTearing(false);
    }, 300);
  }

  const errorAlert = error && (
    <div className="space-y-2">
      <ActionAlert error={error} />
      {error.stale && (
        <button
          type="button"
          className="button button-quiet"
          onClick={() => {
            setError(null);
            router.refresh();
          }}
        >
          {m.reviewFlow.reload}
        </button>
      )}
    </div>
  );

  return (
    <div className={`mx-auto max-w-2xl space-y-3 ${tearing ? "review-tearing" : ""}`}>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {rolloverNotice && (
        <div role="alert" className="rounded-xl border border-warn-line bg-warn-bg px-4 py-3 text-sm text-warn-ink">
          <div className="flex items-start gap-2">
            <WarningIcon />
            <p className="font-semibold">
              {m.reviewFlow.newReviewDay}
            </p>
          </div>
        </div>
      )}

      {step === 1 && (
        <>
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
            <div>
              <h1
                ref={step1HeadingRef}
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight text-ink focus:outline-none"
              >
                {m.reviewFlow.heading(formatShortTaskDate(review.reviewDay, review.reviewDay, locale))}
              </h1>
              {remainingCount > 0 && <p className="mt-1 text-sm text-muted">{m.reviewFlow.intro}</p>}
            </div>
            <span className="text-sm font-medium text-muted tabular-nums">{m.reviewFlow.firstStep}</span>
          </header>

          {remainingCount === 0 && errorAlert}

          {remainingCount > 0 ? (
            <>
              <section className="rounded-xl border border-line bg-surface">
                <div className="flex min-h-12 items-center justify-between gap-3 pr-4 text-sm">
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 pl-4 font-semibold text-ink">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      className="size-5 shrink-0"
                      disabled={pending}
                      checked={selected.length === remainingCount}
                      onChange={(event) => setSelectedIds(event.target.checked ? remaining.map((task) => task.id) : [])}
                    />
                    {m.reviewFlow.selectAll}
                  </label>
                  <span className="text-right text-muted tabular-nums">{m.reviewFlow.progress(processed, effectiveTotal)}</span>
                </div>
                <div role="progressbar" className="h-1 bg-surface-2"
                  aria-valuenow={processed} aria-valuemax={effectiveTotal} aria-label={m.reviewFlow.progress(processed, effectiveTotal)}>
                  <div className="h-full bg-accent" style={{ width: `${processed / effectiveTotal * 100}%` }} />
                </div>
                <ul className="divide-y divide-line">
                  {remaining.map((task) => (
                    <ReviewTaskRow
                      key={task.id}
                      task={task}
                      reviewDay={review.reviewDay}
                      checked={selectedIds.includes(task.id)}
                      disabled={pending}
                      onChange={(checked) => setSelectedIds((ids) =>
                        checked ? [...ids, task.id] : ids.filter((id) => id !== task.id))}
                    />
                  ))}
                </ul>
              </section>

              <div
                className={`z-10 space-y-2 rounded-xl border border-line bg-surface p-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom)+var(--toast-space,0px))] lg:bottom-[calc(1rem+var(--toast-space,0px))] ${selected.length || error ? "shadow-lg [@media(min-height:600px)]:sticky" : ""}`}
                role="group"
                data-review-actions={selected.length || error ? "" : undefined}
                aria-label={m.reviewFlow.chooseDecision}
              >
                {errorAlert}
                <p role="status" className="text-sm font-medium text-muted tabular-nums">
                  {pending ? m.reviewFlow.saving : m.reviewFlow.selected(selected.length)}
                </p>
                <div className="grid grid-cols-6 gap-2">
                  <button type="button" className="button button-primary col-span-3 px-2" disabled={pending || !selected.length}
                    onClick={() => handleDecide({ to: "done" })}>{m.reviewFlow.done}</button>
                  <button type="button" className="button col-span-3 px-2" disabled={pending || !selected.length}
                    onClick={() => handleDecide({ to: "date", date: review.nextDay })}>{m.reviewFlow.tomorrow}</button>
                  <button ref={pickerBtnRef} type="button" className="button col-span-2 px-1" disabled={pending || !selected.length}
                    onClick={() => setPickerOpen(true)}>{m.reviewFlow.anotherDay}</button>
                  <button type="button" className={`button px-1 ${includesCourse ? "col-span-4" : "col-span-2"}`} disabled={pending || !selected.length}
                    onClick={() => handleDecide({ to: "inbox" })}>{selected.some((task) => task.projectId) ? m.reviewFlow.unschedule : m.labels.inbox}</button>
                  {!includesCourse && <button type="button" className="button col-span-2 px-1 text-danger" disabled={pending || !selected.length}
                    onClick={() => handleDecide({ to: "drop" })}>{m.reviewFlow.drop}</button>}
                </div>
              </div>
            </>
          ) : effectiveTotal === 0 ? <EmptyState label={m.reviewFlow.noneToReview} /> : (
            <section className="rounded-xl border border-line bg-surface p-5">
              <h2
                ref={doneHeadingRef}
                tabIndex={-1}
                className="text-xl font-bold text-ink focus:outline-none"
              >
                {m.reviewFlow.reviewed}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {m.reviewFlow.continuePlanning}
              </p>
            </section>
          )}

          {pickerOpen && (
            <DatePickerDialog
              title={m.reviewFlow.chooseDate}
              value={review.nextDay}
              today={review.reviewDay}
              min={review.nextDay}
              allowClear={false}
              anchorRef={pickerBtnRef}
              loadCounts={loadMonthCountsClient}
              onClose={() => {
                setPickerOpen(false);
                requestAnimationFrame(() => pickerBtnRef.current?.focus({ preventScroll: true }));
              }}
              onSelect={(date) => {
                setPickerOpen(false);
                requestAnimationFrame(() => pickerBtnRef.current?.focus({ preventScroll: true }));
                if (!date) return;
                if (date <= review.reviewDay) {
                  setError({
                    message: "reviewDateInvalid",
                    unauthenticated: false,
                  });
                  return;
                }
                handleDecide({ to: "date", date });
              }}
            />
          )}

          <div className="grid gap-2 sm:auto-cols-fr sm:grid-flow-col">
            {remainingCount === 0 && <button type="button" className="button button-primary min-h-12 text-base" onClick={handleFinish}>
              {m.reviewFlow.finishReview}
            </button>}
            <button
              type="button"
              disabled={pending}
              className="button min-h-12 text-base"
              onClick={() => {
                setError(null);
                goToStep(2);
              }}
            >
              {m.reviewFlow.planningTitle}
            </button>
          </div>
          <Link className="mx-auto flex min-h-11 w-fit items-center rounded-lg px-4 text-sm font-medium text-muted hover:text-ink" href="/">
            {m.reviewFlow.backToToday}
          </Link>
        </>
      )}

      {step === 2 && (
        <ReviewPlanning
          planning={planning}
          actions={actions}
          nextDay={review.nextDay}
          reviewDay={review.reviewDay}
          headingRef={step2HeadingRef}
          onBack={() => goToStep(1)}
          remainingCount={remainingCount}
          onFinish={handleFinish}
          onCheckRollover={checkRollover}
        />
      )}

      {step === 3 && (
        <div className="space-y-4">
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
            <div>
              <h1
                ref={step3HeadingRef}
                tabIndex={-1}
                className="text-2xl font-semibold tracking-tight text-ink focus:outline-none"
              >
                {m.common.tomorrow(formatShortTaskDate(review.nextDay, review.reviewDay, locale))}
              </h1>
              <p className="mt-0.5 text-sm text-muted">
                {m.reviewFlow.closed(formatShortTaskDate(review.reviewDay, review.reviewDay, locale))}
              </p>
            </div>
            <Link className="button button-quiet" href="/">
              {m.reviewFlow.backToToday}
            </Link>
          </header>
          <DayView data={planning.day} initialNowMs={initialNowMs} />
        </div>
      )}

      <style jsx>{`
        .review-tearing {
          transform-origin: top center;
          opacity: 0;
          transform: translateY(-24px);
          transition: opacity 240ms ease, transform 280ms ease;
          pointer-events: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .review-tearing {
            transition: none;
            transform: none;
          }
        }
      `}</style>
    </div>
  );
}

function ReviewPlanning({
  planning,
  actions,
  nextDay,
  reviewDay,
  headingRef,
  onBack,
  remainingCount,
  onFinish,
  onCheckRollover,
}: {
  planning: PlanningData;
  actions: ReviewActions;
  nextDay: string;
  reviewDay: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  remainingCount: number;
  onFinish: () => void;
  onCheckRollover: () => boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const { notify } = useUndo();
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, setPending] = useState(false);
  const inFlightRef = useRef(false);

  const { day, inbox, projectTasks } = planning;
  const timelineRows = mergeTimelineRows(day.timed, day.gaps);

  function addFromInbox(task: Task) {
    if (inFlightRef.current) return;
    if (onCheckRollover()) return;
    inFlightRef.current = true;
    setPending(true);
    setError(null);

    void (async () => {
      try {
        const raced = await raceWithTimeout(
          callTaskAction(
            () => actions.decideTask(task.id, { to: "date", date: nextDay }),
            ACTION_ERROR.save,
          ),
        );
        if (raced.timedOut) {
          setError({ message: m.reviewContract.timeout, unauthenticated: false });
          return;
        }
        const result = raced.value;
        if (!result.ok) {
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
          });
          return;
        }
        router.refresh();
        const undoToken = result.data.undo;
        notify(
          withReminderWarning(m.reviewFlow.addedToTomorrow(task.title), result.reminderWarning, m.actionAlert.reminderWarning),
          async () => {
            const undone = await callTaskAction(
              () => actions.undoDecision(undoToken),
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
      } finally {
        inFlightRef.current = false;
        setPending(false);
      }
    })();
  }

  return (
    <div data-review-planning="" className="space-y-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
        <div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight text-ink focus:outline-none"
          >
            {m.common.planTomorrow(formatShortTaskDate(nextDay, reviewDay, locale))}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {m.reviewFlow.planningHint}
          </p>
        </div>
        <span className="text-sm font-medium text-muted tabular-nums">{m.reviewFlow.secondStep}</span>
      </header>

      {error && <ActionAlert error={error} />}

      <DayStats data={day} />

      <OverlapWarning timed={day.timed} />

      <section>
        <div className="bloc-heading-row">
          <h2 className="bloc-heading">{m.reviewFlow.timedItems}</h2>
          <span className="bloc-count">{m.common.items(day.timed.length)}</span>
        </div>

        {timelineRows.length === 0 ? (
          <EmptyState label={m.reviewFlow.noTimedItems} />
        ) : (
          <ol className="overflow-hidden rounded-xl border border-line bg-surface">
            {timelineRows.map((row) => {
              if (row.kind === "gap") {
                return (
                  <li
                    key={row.key}
                    className="grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 border-b border-dashed border-line bg-bg/50 px-2 py-2 text-quiet sm:grid-cols-[84px_minmax(0,1fr)]"
                  >
                    <span className="text-sm font-medium tabular-nums">{row.gap.start}</span>
                    <span className="text-sm font-medium">
                      {locale === "en" ? (
                        <>
                          <span className="sr-only">{m.reviewFlow.free(formatDuration(row.gap.minutes, locale))}</span>
                          <span aria-hidden="true">{m.reviewFlow.free(formatDuration(row.gap.minutes, locale))}</span>
                        </>
                      ) : (
                        m.reviewFlow.free(formatDuration(row.gap.minutes, locale))
                      )}
                    </span>
                  </li>
                );
              }

              const item = row.item;
              const hasOverlap = item.overlaps.length > 0;

              if (row.kind === "leave") {
                return (
                  <li
                    key={row.key}
                    className={`grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-3 border-b border-dashed px-2 py-2 sm:grid-cols-[84px_minmax(0,1fr)] ${
                      hasOverlap ? "border-warn-line bg-warn-bg text-warn-ink" : "border-line bg-surface-2 text-ink"
                    }`}
                  >
                    <div className="text-base font-semibold leading-tight tabular-nums">
                      {item.leaveTime}
                      <span className="block text-xs font-normal text-muted">
                        {item.leavesPreviousDay ? m.reviewFlow.previousDay : formatDuration(item.travelMinutes, locale)}
                      </span>
                    </div>
                    <p className="wrap-anywhere text-sm font-semibold">
                      {m.reviewFlow.leave(item.title)}
                      {hasOverlap ? ` ${m.reviewFlow.overlap}` : ""}
                    </p>
                  </li>
                );
              }

              return (
                <li
                  key={row.key}
                  data-timed-item={`${item.kind}:${item.id}`}
                  tabIndex={-1}
                  className={`border-b border-line last:border-b-0 ${
                    hasOverlap ? "bg-warn-bg" : ""
                  }`}
                >
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-3 px-2 py-3 sm:grid-cols-[84px_minmax(0,1fr)]">
                    <div className={`text-sm font-bold leading-snug tabular-nums ${hasOverlap ? "text-warn-ink" : "text-ink"}`}>
                      {item.startTime}
                      <span className="block text-xs font-normal text-muted">
                        {m.reviewFlow.endsAt(item.endTime, item.endsNextDay)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="wrap-anywhere text-base font-semibold text-ink">{item.title}</p>
                      {item.kind === "task" && (item.task.repeatsWeekly || (item.task.checklist?.length ?? 0) > 0 || (item.task.fileCount ?? 0) > 0 || !item.task.durationMinutes) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted tabular-nums">
                          {item.task.repeatsWeekly && <RepeatMark className="size-3.5" />}
                          <ChecklistMark items={item.task.checklist} />
                          <TaskFilesMark count={item.task.fileCount} />
                          {!item.task.durationMinutes && <span className="text-quiet">{m.estimate.missing}</span>}
                        </div>
                      )}
                      {item.kind === "task" && <ProjectLabel projectId={item.task.projectId} name={item.task.projectName} />}
                      {item.kind === "event" && (item.event.repeatsWeekly || item.event.location) && (
                        <p className="mt-0.5 wrap-anywhere text-xs text-muted">
                          {item.event.repeatsWeekly && item.event.location
                            ? m.reviewFlow.repeatsOn(item.event.location)
                            : item.event.repeatsWeekly
                              ? m.reviewFlow.repeatsWeekly
                              : item.event.location}
                        </p>
                      )}
                      {item.kind === "task" && (
                        <CompactTimeEditor
                          task={item.task}
                          reviewDay={reviewDay}
                          actions={actions}
                        />
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section>
        <div className="bloc-heading-row">
          <h2 className="bloc-heading">{m.reviewFlow.untimedTasks}</h2>
          <span className="bloc-count">{m.common.tasks(day.untimed.length)}</span>
        </div>

        {day.untimed.length === 0 ? (
          <EmptyState label={m.reviewFlow.noUntimedTasks} />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {day.untimed.map((task) => (
              <li key={task.id} className="px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="wrap-anywhere font-medium text-ink">{task.title}</p><ProjectLabel projectId={task.projectId} name={task.projectName} /><CategoryLabel categoryId={task.categoryId} />
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted tabular-nums">
                      {task.repeatsWeekly && <RepeatMark />}
                      <ChecklistMark items={task.checklist} />
                <TaskFilesMark count={task.fileCount} />
                      {task.videoSeconds ? clock(task.videoSeconds) : task.durationMinutes ? (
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
                        <span className="text-quiet">{m.estimate.missing}</span>
                      )}
                      <DueDateLabel task={task} today={reviewDay} />
                    </div>
                  </div>
                </div>
                <CompactTimeEditor task={task} reviewDay={reviewDay} actions={actions} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer px-3 py-3 font-medium">
          {m.reviewFlow.addFromInbox} <span className="text-sm text-muted">({inbox.length})</span>
        </summary>
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {inbox.map((task) => (
            <li key={task.id} className="flex items-center justify-between gap-3 px-3 py-3">
              <div className="min-w-0">
                <p className="wrap-anywhere text-ink">{task.title}</p><ProjectLabel projectId={task.projectId} name={task.projectName} /><CategoryLabel categoryId={task.categoryId} />
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted tabular-nums">
                  {task.repeatsWeekly && <RepeatMark />}
                  <ChecklistMark items={task.checklist} />
                <TaskFilesMark count={task.fileCount} />
                  {task.videoSeconds ? clock(task.videoSeconds) : task.durationMinutes ? (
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
                    <span className="text-quiet">{m.estimate.missing}</span>
                  )}
                  <DueDateLabel task={task} today={reviewDay} />
                </div>
              </div>
              <button
                type="button"
                className="button button-quiet shrink-0 px-3 aria-disabled:opacity-60"
                aria-disabled={pending}
                onClick={() => addFromInbox(task)}
              >
                {m.reviewFlow.add}
              </button>
            </li>
          ))}
          {inbox.length === 0 && (
            <li><EmptyState compact label={m.reviewFlow.emptyInbox} /></li>
          )}
        </ul>
      </details>

      {projectTasks.length > 0 && <details className="rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer px-3 py-3 font-medium">{m.projectLinks.nextInProjects} <span className="text-sm text-muted">({projectTasks.length})</span></summary>
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {projectTasks.slice(0, 5).map(task => <li key={task.id} className="flex items-center justify-between gap-3 px-3 py-3">
            <div className="min-w-0">
              <p className="wrap-anywhere text-ink">{task.title}</p>
              <ProjectLabel projectId={task.projectId} name={task.projectName} />
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted tabular-nums">
                {task.repeatsWeekly && <RepeatMark />}
                <ChecklistMark items={task.checklist} />
                <TaskFilesMark count={task.fileCount} />
                {task.videoSeconds ? clock(task.videoSeconds) : task.durationMinutes ? (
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
                  <span className="text-quiet">{m.estimate.missing}</span>
                )}
              </div>
            </div>
            <button type="button" className="button button-quiet shrink-0 px-3" disabled={pending} onClick={() => addFromInbox(task)}>{m.reviewFlow.add}</button>
          </li>)}
        </ul>
      </details>}

      <div className="flex flex-wrap gap-2">
        {remainingCount === 0 && <button type="button" disabled={pending} className="button button-primary grow" onClick={onFinish}>
          {m.reviewFlow.finishReview}
        </button>}
        <button type="button" disabled={pending} className={remainingCount ? "button button-primary grow" : "button button-quiet"} onClick={onBack}>
          {m.reviewFlow.backToFirstStep}{remainingCount > 0 && ` · ${m.reviewFlow.remaining(remainingCount)}`}
        </button>
      </div>
    </div>
  );
}

function CompactTimeEditor({
  task,
  reviewDay,
  actions,
}: {
  task: Task;
  reviewDay: string;
  actions: ReviewActions;
}) {
  const m = useMessages();
  const router = useRouter();
  const { notify } = useUndo();
  const {
    drafts,
    openTask,
    updateTaskDraft,
    closeDraft,
    acquireFlight,
    releaseFlight,
    registerMounted,
  } = useDraftStore();

  const key = taskDraftKey(task.id);
  const stored = drafts[key];
  const open = Boolean(stored);
  const baselineTask = stored && stored.kind === "task" ? stored.item : task;
  const fields =
    stored && stored.kind === "task" ? stored.fields : initialTaskFields(task);

  const time = fields.startTime;
  const duration = fields.durationMinutes;

  const [error, setError] = useState<InlineError | null>(null);
  const [pending, setPending] = useState(false);
  const estimateError = error && isEstimateErrorKey(error.message) ? m.errors[error.message] : null;
  const formError = error && !isEstimateErrorKey(error.message) ? error : null;

  useEffect(() => {
    if (!open) return;
    return registerMounted(key);
  }, [open, registerMounted, key]);

  function openEditor() {
    setError(null);
    openTask(task, reviewDay);
  }

  function closeEditor() {
    setError(null);
    closeDraft(key);
  }

  function saveValues(nextTime: string, nextDuration: string, closeWhenUnchanged = false) {
    const prevTime = baselineTask.startTime ? baselineTask.startTime.slice(0, 5) : "";
    const prevDuration = baselineTask.videoSeconds ? clock(baselineTask.videoSeconds) : baselineTask.durationMinutes ? String(baselineTask.durationMinutes) : "";

    if (!isCompleteTime(nextTime)) return;
    if (!nextDuration) {
      if (closeWhenUnchanged && nextTime === prevTime) {
        setError(null);
        closeEditor();
        return;
      }
      setError({ message: "estimateRequired", unauthenticated: false });
      return;
    }
    try {
      if (baselineTask.videoSeconds) {
        if (!videoSeconds(nextDuration)) throw new ValidationError("videoDuration");
      } else validateTaskEstimate(Number(nextDuration));
    } catch (err) {
      setError({
        message: err instanceof ValidationError ? err.key : "estimateInvalid",
        unauthenticated: false,
      });
      return;
    }

    // Do nothing if unchanged compared to the opened item baseline (F14).
    if (nextTime === prevTime && nextDuration === prevDuration) {
      setError(null);
      if (closeWhenUnchanged) closeEditor();
      return;
    }

    if (!acquireFlight(key)) return;
    setError(null);
    setPending(true);

    const form = new FormData();
    form.set("plannedDate", baselineTask.plannedDate ?? "");
    form.set("startTime", nextTime);
    form.set(baselineTask.videoSeconds ? "videoDuration" : "durationMinutes", nextDuration);

    void (async () => {
      try {
        const raced = await raceWithTimeout(
          callTaskAction(() => actions.updateTask(task.id, form), ACTION_ERROR.save),
        );
        if (raced.timedOut) {
          setError({ message: m.reviewContract.timeout, unauthenticated: false });
          return;
        }
        const result = raced.value;
        if (!result.ok) {
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
          });
          return;
        }

        closeDraft(key);
        router.refresh();

        const label = nextTime
          ? m.reviewFlow.timeSaved(nextTime, task.title)
          : m.reviewFlow.timeCleared(task.title);
        notify(withReminderWarning(label, result.reminderWarning, m.actionAlert.reminderWarning), async () => {
          const undoForm = new FormData();
          undoForm.set("plannedDate", baselineTask.plannedDate ?? "");
          undoForm.set("startTime", prevTime);
          if (baselineTask.videoSeconds) undoForm.set("videoDuration", prevDuration);
          else if (prevDuration && isValidTaskEstimate(Number(prevDuration))) {
            undoForm.set("durationMinutes", prevDuration);
          }
          const undone = await callTaskAction(
            () => actions.updateTask(task.id, undoForm),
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
        });
      } finally {
        releaseFlight(key);
        setPending(false);
      }
    })();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      saveValues(time, duration);
    }
  }

  return (
    <div className="mt-2" onBlur={(e) => {
      if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) saveValues(time, duration);
    }}>
      <button
        type="button"
        className="min-h-11 cursor-pointer rounded border border-line bg-surface px-3 text-sm font-medium text-muted hover:bg-surface-2 hover:text-ink"
        aria-expanded={open}
        onClick={() => (open ? saveValues(time, duration, true) : openEditor())}
      >
        {open ? m.reviewFlow.closeTimeEditor : task.startTime ? m.reviewFlow.changeTime : m.reviewFlow.scheduleTime}
      </button>

      {open && (
        <div
          className="mt-2 flex flex-col gap-2 rounded border border-line bg-bg p-3"
        >
          {formError && <ActionAlert error={formError} className="w-full" />}
          <div className="grid grid-cols-2 items-start gap-2">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink">
              {m.reviewFlow.startTime}
              <input
                className="field min-w-0 w-full font-normal"
                type="time"
                value={time}
                onChange={(e) => {
                  setError((cur) => (cur?.unauthenticated ? cur : null));
                  updateTaskDraft(task.id, { startTime: e.target.value });
                }}
                onKeyDown={handleKeyDown}
              />
            </label>
            <div className="min-w-0">
              <EstimateInput video={!!task.videoSeconds}
                value={duration}
                disabled={pending}
                error={estimateError}
                labelClassName="text-xs font-semibold text-ink"
                onChange={(next) => {
                  setError((cur) => (cur?.unauthenticated ? cur : null));
                  updateTaskDraft(task.id, { durationMinutes: next });
                }}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              className="button button-quiet aria-disabled:opacity-60"
              aria-disabled={pending}
              onClick={() => saveValues(time, duration)}
            >
              {pending ? m.reviewFlow.saving : m.reviewFlow.save}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
