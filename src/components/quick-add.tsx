"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { addTask } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { DatePickerField } from "@/components/date-picker";
import { useDraftStore } from "@/components/draft-store";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { ACTION_ERROR, callTaskAction, localDate, TITLE_MAX } from "@/lib/tasks";

export function QuickAdd({ today }: { today: string }) {
  const { acquireFlight, releaseFlight } = useDraftStore();
  const draftIdRef = useRef<string>("");
  const [title, setTitle] = useState("");
  const [plannedDate, setPlannedDate] = useState<string | null>(null);
  const [startTime, setStartTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<InlineError | null>(null);
  const [savedMessage, setSavedMessage] = useState("");
  const [pending, startTransition] = useTransition();

  // Live snapshot ref so delayed async responses never read stale closure values.
  const latestRef = useRef({ title, plannedDate, startTime, durationMinutes });
  useEffect(() => {
    latestRef.current = { title, plannedDate, startTime, durationMinutes };
  }, [title, plannedDate, startTime, durationMinutes]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!acquireFlight("quick-add")) return;
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID();

    const submitted = { title, plannedDate, startTime, durationMinutes };
    const form = new FormData(event.currentTarget);
    form.set("id", draftIdRef.current);
    form.set("plannedDate", submitted.plannedDate ?? "");
    form.set("startTime", submitted.startTime);
    form.set("durationMinutes", submitted.durationMinutes);
    setError(null);
    setSavedMessage("");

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
        setSavedMessage(submitted.plannedDate ? "Đã thêm việc." : "Đã lưu vào Inbox.");
      } finally {
        releaseFlight("quick-add");
      }
    });
  }

  return (
    <form noValidate data-quick-add="true" onSubmit={handleSubmit} className="space-y-2">
      <div className="flex gap-2">
        <input
          className="field min-w-0 flex-1"
          name="title"
          aria-label="Ghi nhanh việc mới"
          placeholder="Ghi nhanh việc mới vào Inbox"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={TITLE_MAX}
          autoComplete="off"
          aria-required="true"
        />
        <button type="submit" className="button button-primary" disabled={pending}>
          Lưu
        </button>
      </div>

      {/* Always keep summary row mounted so blur never shifts the page and swallows taps. */}
      <details
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
        className="rounded border border-line bg-surface px-3"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium text-muted hover:text-ink">
          <span>Thêm ngày và giờ (không bắt buộc)</span>
          <span className="text-xs text-quiet">{expanded ? "Thu gọn" : "Mở rộng"}</span>
        </summary>
        <div className="mt-2 grid gap-3 pb-3 sm:grid-cols-3">
          <DatePickerField
            name="plannedDate"
            label="Ngày làm"
            title="Chọn ngày làm"
            value={plannedDate}
            today={today}
            loadCounts={loadMonthCountsClient}
            onChange={(next) => {
              setPlannedDate(next);
              if (!next) setStartTime("");
            }}
          />
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Giờ bắt đầu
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
            Thời lượng ước tính
            <select
              className="field font-normal"
              name="durationMinutes"
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(event.target.value)}
            >
              <option value="">Không đặt</option>
              <option value="15">15 phút</option>
              <option value="30">30 phút</option>
              <option value="45">45 phút</option>
              <option value="60">60 phút</option>
              <option value="90">90 phút</option>
              <option value="120">2 giờ</option>
            </select>
          </label>
        </div>
      </details>

      {error ? (
        <ActionAlert error={error} />
      ) : (
        (pending || savedMessage) && (
          <p role="status" className="text-sm text-ok-ink">
            {pending ? "Đang lưu…" : savedMessage}
          </p>
        )
      )}
    </form>
  );
}
