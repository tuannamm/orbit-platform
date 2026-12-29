"use client";

import { useMessages } from "@/lib/i18n/provider";

import { CategoryPicker } from "@/components/category-picker";
import { EstimateInput } from "@/components/estimate-input";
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
import { resolveActiveDate } from "@/lib/ui-dates";
import { CalendarAdd, useCalendarChoices } from "./calendar-add";
import { VideoLinksField } from "./task-videos";
import { EventForm } from "./event-form";
import { PageTabs } from "./page-tabs";
import { DraftProvider, useDraftStore } from "@/components/draft-store";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import { ACTION_ERROR, callTaskAction, localDate, TASK_ESTIMATE_DEFAULT, TITLE_MAX } from "@/lib/tasks";

function ProjectPicker({ date, today, close }: { date: string; today: string; close: () => void }) {
  const m = useMessages();
  const rows = useCalendarChoices(true);
  if (rows === undefined) return <div className="flex items-center justify-between p-4">
    <span role="status" className="text-sm text-muted">{m.AppProjectsLoading.loading}</span>
    <button type="button" className="button" onClick={close}>{m.projects.cancel}</button>
  </div>;
  return <DraftProvider>
    <CalendarAdd rows={rows} date={date} today={today} close={close} />
  </DraftProvider>;
}

export function QuickAdd({ today }: { today: string }) {
  const m = useMessages();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const { acquireFlight, releaseFlight } = useDraftStore();
  const { notify } = useUndo();
  const pathname = usePathname();
  const [date, setDate] = useState<string | null>(null);
  const [tab, setTab] = useState("quick-task");
  const close = () => dialog.current?.close();
  const draftIdRef = useRef<string>("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [videoLinks, setVideoLinks] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [plannedDate, setPlannedDate] = useState<string | null>(null);
  const [startTime, setStartTime] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(String(TASK_ESTIMATE_DEFAULT));
  const [error, setError] = useState<InlineError | null>(null);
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
        setVideoLinks(null);
        draftIdRef.current = crypto.randomUUID();
        const cur = latestRef.current;
        const detailsUnchanged =
          cur.plannedDate === submitted.plannedDate &&
          cur.startTime === submitted.startTime;

        if (cur.title === submitted.title) setTitle("");
        if (cur.plannedDate === submitted.plannedDate) setPlannedDate(null);
        if (cur.startTime === submitted.startTime) setStartTime("");
        if (cur.durationMinutes === submitted.durationMinutes) setDurationMinutes(String(TASK_ESTIMATE_DEFAULT));
        if (detailsUnchanged && cur.title === submitted.title && cur.durationMinutes === submitted.durationMinutes) dialog.current?.close();
        notify(withReminderWarning(submitted.plannedDate ? m.quickAdd.taskAdded : m.quickAdd.savedToInbox, result.reminderWarning, m.actionAlert.reminderWarning));
      } finally {
        releaseFlight("quick-add");
      }
    });
  }

  if (pathname === "/calendar" || pathname === "/settings" || pathname === "/projects" || pathname.startsWith("/projects/")) return null;

  const quickForm = (
      <form noValidate data-quick-add="true" onSubmit={handleSubmit} className="space-y-4 px-4 pb-4">
        <VideoLinksField value={videoLinks} disabled={pending} onChange={text => {
          setVideoLinks(text);
          setError(cur => cur?.unauthenticated ? cur : null);
        }}>
          <input
            ref={titleInput}
            className="field"
            name="title"
            aria-label={m.quickAdd.titleLabel}
            placeholder={m.quickAdd.titlePlaceholder}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setError((cur) => (cur?.unauthenticated ? cur : null));
            }}
            maxLength={TITLE_MAX}
            autoComplete="off"
            aria-required="true"
          />
        </VideoLinksField>
        <div className="grid grid-cols-2 gap-3">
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
              }}
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <EstimateInput
            value={durationMinutes}
            onChange={(value) => {
              setDurationMinutes(value);
              setError((cur) => (cur?.unauthenticated ? cur : null));
            }}
            disabled={pending}
          />
          <CategoryPicker paired value={categoryId} onChange={setCategoryId} disabled={pending} />
        </div>
        {error && <ActionAlert error={error} />}
        <div className="flex gap-2">
          <button type="button" className="button flex-1" disabled={pending} onClick={close}>{m.taskItem.close}</button>
          <button type="submit" className="button button-primary flex-1" disabled={pending}>{m.quickAdd.save}</button>
        </div>
      </form>
  );

  return <>
    <button type="button" className="quick-add-trigger fixed right-4 z-30 size-11 cursor-pointer items-center justify-center rounded-full text-on-accent opacity-60 transition-opacity hover:opacity-100 focus-visible:opacity-100 active:opacity-100 lg:right-6"
      aria-label={m.quickAdd.add} aria-haspopup="dialog" onClick={() => {
        const day = pathname === "/plan" ? resolveActiveDate(new URLSearchParams(window.location.search).get("date") ?? undefined, today) : null;
        setDate(day ?? today);
        if (!title && !startTime && !categoryId) setPlannedDate(day);
        dialog.current?.showModal();
        titleInput.current?.focus();
      }}>
      <svg className="size-8 rounded-full bg-accent p-1 shadow-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
    </button>
    <dialog ref={dialog} aria-label={m.quickAdd.add}
      className="m-auto h-[min(90dvh,30rem)] w-[min(94vw,28rem)] grid-rows-[auto_minmax(0,1fr)] overflow-clip open:grid [&>[role=tabpanel]]:overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50 [&>[role=tablist]]:m-3 [&>[role=tablist]]:mb-4"
      onClose={() => { if (!videoLinks) setVideoLinks(null); setDate(null); setTab("quick-task"); }}
      onCancel={event => {
        const cancel = event.currentTarget.querySelector<HTMLButtonElement>("[data-close-task]");
        if (pending || cancel) event.preventDefault();
        if (!pending) cancel?.click();
      }}>
      <PageTabs label={m.quickAdd.add} local={{ id: tab, select: id => {
        if (pending) return;
        setTab(id);
      } }} tabs={[
        { id: "quick-task", label: m.calendarView.newTask, content: quickForm },
        { id: "quick-project", label: m.quickAdd.projects, content: date && <ProjectPicker date={date} today={today} close={close} /> },
        { id: "quick-event", label: m.calendarView.appointment, content: date && <EventForm initialDate={date} today={today} onDone={close} onCancel={close} /> },
      ]} />
    </dialog>
  </>;
}
