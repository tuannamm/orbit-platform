"use client";

import Link from "next/link";
import { CategoryLabel } from "@/components/category-label";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Task } from "@/db/schema";
import {
  ActionAlert,
  type InlineError,
  REMINDER_WARNING_TEXT,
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
  TIMEOUT_ERROR,
  type Decision,
  type PlanningData,
  type ReviewActions,
  type ReviewData,
} from "@/components/review-contract";
import { useUndo } from "@/components/undo-toast";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { decidedStorageKey, readDecidedIds } from "@/components/review-storage";
import { reviewAgeLabel } from "@/lib/review-age";
import { diffDays, type TimedItem } from "@/lib/schedule";
import { ACTION_ERROR, callTaskAction, formatDate, localDate } from "@/lib/tasks";
import { mergeTimelineRows } from "@/lib/timeline";
import { formatDurationVi, formatShortTaskDate } from "@/lib/ui-dates";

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

function isValidDuration(value: string, required: boolean): boolean {
  if (value === "") return !required;
  if (!/^\d+$/.test(value)) return false;
  const num = Number(value);
  return Number.isInteger(num) && num >= 1 && num <= 1440;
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
        Hạn chót {formatDate(task.dueDate)}
        {late && !hideOverdueText ? `, quá hạn ${ageDays} ngày` : ""}
      </span>
      <span aria-hidden="true">{formatShortTaskDate(task.dueDate, today)}</span>
    </span>
  );
}

function decisionUndoText(decision: Decision, title: string, nextDay: string, today: string): string {
  if (decision.to === "date") {
    if (decision.date === nextDay) return `Đã chuyển sang ngày mai: ${title}`;
    return `Đã chuyển sang ${formatShortTaskDate(decision.date, today)}: ${title}`;
  }
  if (decision.to === "inbox") return `Đã chuyển vào Inbox: ${title}`;
  if (decision.to === "drop") return `Đã bỏ: ${title}`;
  return `Đã đánh dấu xong: ${title}`;
}

function uniqueOverlaps(timed: TimedItem[]) {
  const seen = new Set<string>();
  const pairs: { a: string; b: string; start: string; end: string; minutes: number }[] = [];
  for (const item of timed) {
    for (const ov of item.overlaps) {
      const ids = [`${item.kind}:${item.id}`, `${ov.kind}:${ov.id}`].sort().join("|");
      const key = `${ids}:${ov.start}:${ov.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ a: item.title, b: ov.title, start: ov.start, end: ov.end, minutes: ov.minutes });
    }
  }
  return pairs;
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
  const router = useRouter();
  const { notify } = useUndo();

  const storageKey = decidedStorageKey(userId, review.reviewDay);
  const [decidedIds, setDecidedIds] = useState<string[]>([]);
  const [initialTotal, setInitialTotal] = useState(() => review.tasks.length);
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
  const cardHeadingRef = useRef<HTMLHeadingElement>(null);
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
  const current = remaining[0];
  const effectiveTotal = Math.max(initialTotal, tasks.length, decidedIds.length);
  const remainingCount = remaining.length;
  const currentIndex = Math.min(Math.max(effectiveTotal - remainingCount + 1, 1), Math.max(effectiveTotal, 1));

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

  // Focus next task / closing heading after a decision without jumping scroll on mobile (F2).
  useEffect(() => {
    if (!focusAfterDecisionRef.current || step !== 1) return;
    focusAfterDecisionRef.current = false;
    const target = current ? cardHeadingRef.current : doneHeadingRef.current;
    requestAnimationFrame(() => target?.focus({ preventScroll: true }));
  }, [current, step]);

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

  function handleDecide(task: Task, decision: Decision) {
    if (inFlightRef.current) return;
    if (checkRollover()) return;
    inFlightRef.current = true;
    setPending(true);
    setError(null);

    const nextTaskAfter = remaining.find((t) => t.id !== task.id);

    void (async () => {
      try {
        const raced = await raceWithTimeout(
          callTaskAction(() => actions.decideTask(task.id, decision), ACTION_ERROR.save),
        );
        if (raced.timedOut) {
          setError({ message: TIMEOUT_ERROR, unauthenticated: false });
          return;
        }
        const result = raced.value;
        if (!result.ok) {
          const isStale = result.code === "invalid";
          setError({
            message: result.error,
            unauthenticated: result.code === "unauthenticated",
            stale: isStale,
          });
          if (isStale) {
            router.refresh();
          }
          return;
        }

        const label = decisionUndoText(decision, task.title, review.nextDay, review.reviewDay);
        focusAfterDecisionRef.current = true;
        setAnnouncement(
          nextTaskAfter
            ? `${label}. Tiếp theo: ${nextTaskAfter.title}.`
            : `${label}. Đã chốt xong các việc còn lại.`,
        );
        updateDecidedIds((ids) => (ids.includes(task.id) ? ids : [...ids, task.id]));
        router.refresh();

        const undoToken = result.data.undo;
        notify(withReminderWarning(label, result.reminderWarning), async () => {
          const undone = await callTaskAction(
            () => actions.undoDecision(undoToken),
            ACTION_ERROR.update,
          );
          if (!undone.ok) {
            notify(undone.error, undefined, {
              unauthenticated: undone.code === "unauthenticated",
            });
            return;
          }
          if (undone.reminderWarning) notify(REMINDER_WARNING_TEXT);
          updateDecidedIds((ids) => ids.filter((id) => id !== task.id));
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

  const age = current ? reviewAgeLabel(current, review.reviewDay) : null;

  return (
    <div className={`mx-auto max-w-2xl space-y-5 ${tearing ? "review-tearing" : ""}`}>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {rolloverNotice && (
        <div role="alert" className="rounded-xl border border-warn-line bg-warn-bg px-4 py-3 text-sm text-warn-ink">
          <div className="flex items-start gap-2">
            <WarningIcon />
            <p className="font-semibold">
              Đã sang ngày chốt mới (sau 03:00). Trang đang tải lại để cập nhật đúng danh sách.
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
                Chốt ngày {formatShortTaskDate(review.reviewDay, review.reviewDay)}
              </h1>
              <p className="mt-0.5 text-sm text-muted">
                Quyết định từng việc còn lại trước khi xếp ngày mai.
              </p>
            </div>
            <span className="text-sm font-medium text-muted tabular-nums">Bước 1/2</span>
          </header>

          {error && (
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
                  Tải lại
                </button>
              )}
            </div>
          )}

          {current ? (
            <section className="rounded-xl border border-line bg-surface p-4 sm:p-6">
              <div className="mb-3 flex items-center justify-between gap-2 text-sm text-muted tabular-nums">
                <span>
                  Việc {currentIndex} trên {effectiveTotal}
                </span>
                <span>Còn {remainingCount} việc</span>
              </div>

              <h2
                ref={cardHeadingRef}
                tabIndex={-1}
                className="wrap-anywhere text-xl font-bold leading-snug text-ink focus:outline-none sm:text-2xl"
              >
                {current.title}
              </h2>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted tabular-nums">
                {current.startTime ? <span>{current.startTime.slice(0, 5)}</span> : <span>Chưa xếp giờ</span>}
                {current.durationMinutes ? <span>{formatDurationVi(current.durationMinutes)}</span> : null}
                <DueDateLabel
                  task={current}
                  today={review.reviewDay}
                  hideOverdueText={age?.kind === "overdue"}
                />
                {age && (
                  <span className={age.kind === "overdue" ? "font-semibold text-warn-ink" : "text-muted"}>
                    {age.text}
                  </span>
                )}
              </div>

              <div
                className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4"
                role="group"
                aria-label="Chọn hướng xử lý việc này"
              >
                <button
                  type="button"
                  className="button button-primary min-h-14 min-w-0 whitespace-normal px-2 text-center aria-disabled:opacity-60"
                  aria-disabled={pending}
                  onClick={() => handleDecide(current, { to: "date", date: review.nextDay })}
                >
                  Ngày mai
                </button>
                <button
                  ref={pickerBtnRef}
                  type="button"
                  className="button min-h-14 min-w-0 whitespace-normal px-2 text-center aria-disabled:opacity-60"
                  aria-disabled={pending}
                  onClick={() => {
                    if (!pending) setPickerOpen(true);
                  }}
                >
                  Ngày khác
                </button>
                <button
                  type="button"
                  className="button min-h-14 min-w-0 whitespace-normal px-2 text-center aria-disabled:opacity-60"
                  aria-disabled={pending}
                  onClick={() => handleDecide(current, { to: "inbox" })}
                >
                  Inbox
                </button>
                <button
                  type="button"
                  className="button min-h-14 min-w-0 whitespace-normal px-2 text-center aria-disabled:opacity-60"
                  aria-disabled={pending}
                  onClick={() => handleDecide(current, { to: "drop" })}
                >
                  Bỏ
                </button>
                <button
                  type="button"
                  className="button button-quiet col-span-2 min-h-12 min-w-0 whitespace-normal px-2 text-center aria-disabled:opacity-60 sm:col-span-4"
                  aria-disabled={pending}
                  onClick={() => handleDecide(current, { to: "done" })}
                >
                  Đã xong
                </button>
              </div>

              {pending && (
                <p role="status" className="mt-3 text-sm text-muted">
                  Đang lưu…
                </p>
              )}
            </section>
          ) : (
            <section className="rounded-xl border border-line bg-surface p-5">
              <h2
                ref={doneHeadingRef}
                tabIndex={-1}
                className="text-xl font-bold text-ink focus:outline-none"
              >
                {effectiveTotal > 0 ? "Đã chốt xong các việc còn lại" : "Không còn việc cần chốt"}
              </h2>
              <p className="mt-1 text-sm text-muted">
                Chuyển sang bước 2 để xem lịch và xếp giờ cho ngày mai.
              </p>
            </section>
          )}

          {pickerOpen && (
            <DatePickerDialog
              title="Chọn ngày khác"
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
                    message: "Hãy chọn ngày sau ngày đang chốt.",
                    unauthenticated: false,
                  });
                  return;
                }
                if (current) {
                  handleDecide(current, { to: "date", date });
                }
              }}
            />
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`button min-h-11 min-w-0 max-w-full whitespace-normal text-center ${current ? "button-quiet" : "button-primary"}`}
              onClick={() => {
                setError(null);
                goToStep(2);
              }}
            >
              Sang bước 2: Xếp ngày mai
            </button>
            <Link className="button button-quiet min-h-11" href="/">
              Về Hôm nay
            </Link>
          </div>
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
                Ngày mai, {formatShortTaskDate(review.nextDay, review.reviewDay)}
              </h1>
              <p className="mt-0.5 text-sm text-muted">
                Đã khép lại ngày {formatShortTaskDate(review.reviewDay, review.reviewDay)}.
              </p>
            </div>
            <Link className="button button-quiet" href="/">
              Về Hôm nay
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
  onFinish,
  onCheckRollover,
}: {
  planning: PlanningData;
  actions: ReviewActions;
  nextDay: string;
  reviewDay: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onBack: () => void;
  onFinish: () => void;
  onCheckRollover: () => boolean;
}) {
  const router = useRouter();
  const { notify } = useUndo();
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, setPending] = useState(false);
  const inFlightRef = useRef(false);

  const { day, inbox } = planning;
  const totalMinutes = day.totals.durationMinutes + day.totals.travelMinutes;
  const overlaps = uniqueOverlaps(day.timed);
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
          setError({ message: TIMEOUT_ERROR, unauthenticated: false });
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
          withReminderWarning(`Đã thêm vào ngày mai: ${task.title}`, result.reminderWarning),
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
              if (undone.reminderWarning) notify(REMINDER_WARNING_TEXT);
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
    <>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
        <div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight text-ink focus:outline-none"
          >
            Xếp ngày mai: {formatShortTaskDate(nextDay, reviewDay)}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Chọn việc từ Inbox và đặt giờ nếu cần.
          </p>
        </div>
        <span className="text-sm font-medium text-muted tabular-nums">Bước 2/2</span>
      </header>

      {error && <ActionAlert error={error} />}

      <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-line bg-surface-2 px-4 py-3 text-sm">
        <strong className="text-ink tabular-nums">
          Tổng đã xếp: {formatDurationVi(totalMinutes)}
        </strong>
        <span className="text-muted tabular-nums">
          {formatDurationVi(day.totals.durationMinutes)} việc và lịch, {formatDurationVi(day.totals.travelMinutes)} di chuyển
        </span>
      </div>

      {overlaps.length > 0 && (
        <div role="alert" className="rounded-xl border border-warn-line bg-warn-bg px-4 py-3 text-warn-ink">
          <div className="flex items-start gap-2">
            <WarningIcon />
            <p className="text-sm font-bold">Cảnh báo trùng giờ (tính cả di chuyển)</p>
          </div>
          <ul className="mt-1 space-y-1 text-sm">
            {overlaps.map((ov, i) => (
              <li key={i} className="wrap-anywhere tabular-nums">
                Từ {ov.start} đến {ov.end} ({ov.minutes} phút): &ldquo;{ov.a}&rdquo; chạm &ldquo;{ov.b}&rdquo;.
              </li>
            ))}
          </ul>
        </div>
      )}

      <section>
        <div className="bloc-heading-row">
          <h2 className="bloc-heading">Lịch hẹn và việc có giờ</h2>
          <span className="bloc-count">{day.timed.length} mục</span>
        </div>

        {timelineRows.length === 0 ? (
          <p className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-muted">
            Chưa có mục có giờ cho ngày mai.
          </p>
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
                    <span className="text-sm font-medium">Trống {formatDurationVi(row.gap.minutes)}</span>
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
                        {item.leavesPreviousDay ? "hôm trước" : `${item.travelMinutes} phút`}
                      </span>
                    </div>
                    <p className="wrap-anywhere text-sm font-semibold">
                      Xuất phát: {item.title}
                      {hasOverlap ? " (trùng giờ)" : ""}
                    </p>
                  </li>
                );
              }

              return (
                <li
                  key={row.key}
                  className={`border-b border-line last:border-b-0 ${
                    hasOverlap && !item.leaveTime ? "bg-warn-bg" : ""
                  }`}
                >
                  <div className="grid grid-cols-[76px_minmax(0,1fr)] items-start gap-x-3 px-2 py-3 sm:grid-cols-[84px_minmax(0,1fr)]">
                    <div className={`text-sm font-bold leading-snug tabular-nums ${hasOverlap ? "text-warn-ink" : "text-ink"}`}>
                      {item.startTime}
                      <span className="block text-xs font-normal text-muted">
                        đến {item.endTime}
                        {item.endsNextDay ? " (+1)" : ""}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="wrap-anywhere text-base font-semibold text-ink">{item.title}</p>
                      {item.kind === "event" && (item.event.repeatsWeekly || item.event.location) && (
                        <p className="mt-0.5 wrap-anywhere text-xs text-muted">
                          {item.event.repeatsWeekly && item.event.location
                            ? `Lặp hằng tuần (${item.event.location})`
                            : item.event.repeatsWeekly
                              ? "Lặp hằng tuần"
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
          <h2 className="bloc-heading">Việc chưa xếp giờ</h2>
          <span className="bloc-count">{day.untimed.length} việc</span>
        </div>

        {day.untimed.length === 0 ? (
          <p className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-muted">
            Chưa có việc không giờ cho ngày mai.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {day.untimed.map((task) => (
              <li key={task.id} className="px-3 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="wrap-anywhere font-medium text-ink">{task.title}</p><CategoryLabel categoryId={task.categoryId} />
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted tabular-nums">
                      {task.durationMinutes ? <span>{formatDurationVi(task.durationMinutes)}</span> : null}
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

      <section>
        <div className="bloc-heading-row">
          <h2 className="bloc-heading">Thêm từ Inbox</h2>
          <span className="bloc-count">{inbox.length} việc</span>
        </div>

        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {inbox.map((task) => (
            <li key={task.id} className="flex items-center justify-between gap-3 px-3 py-3">
              <div className="min-w-0">
                <p className="wrap-anywhere text-ink">{task.title}</p><CategoryLabel categoryId={task.categoryId} />
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted tabular-nums">
                  {task.durationMinutes ? <span>{formatDurationVi(task.durationMinutes)}</span> : null}
                  <DueDateLabel task={task} today={reviewDay} />
                </div>
              </div>
              <button
                type="button"
                className="button button-quiet shrink-0 px-3 aria-disabled:opacity-60"
                aria-disabled={pending}
                onClick={() => addFromInbox(task)}
              >
                Thêm
              </button>
            </li>
          ))}
          {inbox.length === 0 && (
            <li className="px-3 py-4 text-sm text-muted">Inbox đang trống.</li>
          )}
        </ul>
      </section>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="button button-primary" onClick={onFinish}>
          Hoàn tất chốt ngày
        </button>
        <button type="button" className="button button-quiet" onClick={onBack}>
          Quay lại bước 1
        </button>
      </div>
    </>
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
    const prevDuration = baselineTask.durationMinutes ? String(baselineTask.durationMinutes) : "";

    if (!isCompleteTime(nextTime)) return;
    const effectiveDuration = nextTime && nextDuration === "" ? "30" : nextDuration;
    if (!isValidDuration(effectiveDuration, Boolean(nextTime))) {
      setError({ message: "Thời lượng phải từ 1 đến 1440 phút.", unauthenticated: false });
      return;
    }

    // Do nothing if unchanged compared to the opened item baseline (F14).
    if (nextTime === prevTime && effectiveDuration === prevDuration) {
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
    form.set("durationMinutes", effectiveDuration);

    void (async () => {
      try {
        const raced = await raceWithTimeout(
          callTaskAction(() => actions.updateTask(task.id, form), ACTION_ERROR.save),
        );
        if (raced.timedOut) {
          setError({ message: TIMEOUT_ERROR, unauthenticated: false });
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
          ? `Đã lưu giờ ${nextTime}: ${task.title}`
          : `Đã xóa giờ: ${task.title}`;
        notify(withReminderWarning(label, result.reminderWarning), async () => {
          const undoForm = new FormData();
          undoForm.set("plannedDate", baselineTask.plannedDate ?? "");
          undoForm.set("startTime", prevTime);
          undoForm.set("durationMinutes", prevDuration);
          const undone = await callTaskAction(
            () => actions.updateTask(task.id, undoForm),
            ACTION_ERROR.update,
          );
          if (!undone.ok) {
            notify(undone.error, undefined, {
              unauthenticated: undone.code === "unauthenticated",
            });
          } else {
            if (undone.reminderWarning) notify(REMINDER_WARNING_TEXT);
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
        {open ? "Đóng chỉnh giờ" : task.startTime ? "Đổi giờ" : "Xếp giờ"}
      </button>

      {open && (
        <div
          className="mt-2 flex flex-wrap items-end gap-2 rounded border border-line bg-bg p-3"
        >
          {error && <ActionAlert error={error} className="w-full" />}
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-ink">
            Giờ bắt đầu
            <input
              className="field min-w-0 w-full font-normal"
              type="time"
              value={time}
              onChange={(e) => {
                setError(null);
                updateTaskDraft(task.id, { startTime: e.target.value });
              }}
              onKeyDown={handleKeyDown}
            />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-ink">
            Thời lượng (phút)
            <input
              className="field min-w-0 w-full font-normal"
              type="number"
              min="1"
              max="1440"
              inputMode="numeric"
              value={duration}
              onChange={(e) => {
                setError(null);
                updateTaskDraft(task.id, { durationMinutes: e.target.value });
              }}
              onKeyDown={handleKeyDown}
            />
          </label>
          <button
            type="button"
            className="button button-quiet aria-disabled:opacity-60"
            aria-disabled={pending}
            onClick={() => saveValues(time, duration)}
          >
            {pending ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      )}
    </div>
  );
}
