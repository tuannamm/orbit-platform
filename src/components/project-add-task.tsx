"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addTask } from "@/app/actions";
import { ActionAlert, type InlineError, withReminderWarning } from "./action-alert";
import { EstimateInput } from "./estimate-input";
import { useUndo } from "./undo-toast";
import { useMessages } from "@/lib/i18n/provider";
import { ACTION_ERROR, callTaskAction, TASK_ESTIMATE_DEFAULT, TITLE_MAX } from "@/lib/tasks";

export function InlineAddTask({
  course,
  projectId,
  stageId,
  defaultOpen = false,
}: {
  course: boolean;
  projectId: string;
  stageId: string | null;
  defaultOpen?: boolean;
}) {
  const m = useMessages();
  const router = useRouter();
  const { notify } = useUndo();
  const [open, setOpen] = useState(defaultOpen);
  const [title, setTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(course ? "" : String(TASK_ESTIMATE_DEFAULT));
  const [videoDuration, setVideoDuration] = useState("");
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const draftIdRef = useRef("");
  const flight = useRef(false);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!pending && restoreFocus.current) {
      restoreFocus.current = false;
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [pending]);

  function show() {
    setOpen(true);
    setError(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError({ message: "titleRequired", unauthenticated: false });
      inputRef.current?.focus();
      return;
    }
    if (!draftIdRef.current) draftIdRef.current = crypto.randomUUID();
    const form = new FormData();
    form.set("id", draftIdRef.current);
    form.set("title", trimmed);
    if (course) form.set("videoDuration", videoDuration);
    if (!course || durationMinutes) form.set("durationMinutes", durationMinutes);
    form.set("projectId", projectId);
    if (stageId) form.set("stageId", stageId);

    flight.current = true;
    restoreFocus.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(() => addTask(form), ACTION_ERROR.save);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        draftIdRef.current = crypto.randomUUID();
        setTitle("");
        if (course) { setVideoDuration(""); setDurationMinutes(""); }
        notify(
          withReminderWarning(m.projects.taskAdded, result.reminderWarning, m.actionAlert.reminderWarning),
        );
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={show}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 border-t border-line px-3 text-left text-sm font-medium text-accent hover:bg-surface-2"
      >
        <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        {m.projects.addTask}
      </button>
    );
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !pending) {
          event.preventDefault();
          setOpen(false); setVideoDuration("");
          setDurationMinutes(course ? "" : String(TASK_ESTIMATE_DEFAULT));
          setError(null);
        }
      }}
      className="space-y-2 border-t border-line bg-bg/50 px-3 py-2"
    >
      <div className="flex flex-wrap gap-2">
        <div className="flex min-w-0 flex-1 basis-52 gap-1.5 sm:gap-2">
          <input
            ref={inputRef}
            className="field min-w-0 flex-1"
            name="title"
            aria-label={m.projects.addTaskPlaceholder}
            placeholder={m.projects.addTaskPlaceholder}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setError((cur) => (cur?.unauthenticated ? cur : null));
            }}
            maxLength={TITLE_MAX}
            autoComplete="off"
            disabled={pending}
          />
        </div>
        <div className="flex min-w-0 gap-2">
          {course && <EstimateInput video disabled={pending} value={videoDuration} onChange={setVideoDuration} />}
          <EstimateInput optional={course}
            compact={!course}
            value={durationMinutes}
            onChange={(value) => {
              setDurationMinutes(value);
              setError((cur) => (cur?.unauthenticated ? cur : null));
            }}
            disabled={pending}
          />
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="submit" className="button button-primary px-3" disabled={pending}>
            {m.projects.addTaskSave}
          </button>
          <button
            type="button"
            className="button button-quiet px-3"
            disabled={pending}
            onClick={() => {
              setOpen(false); setVideoDuration("");
              setDurationMinutes(course ? "" : String(TASK_ESTIMATE_DEFAULT));
              setError(null);
            }}
          >
            {m.projects.addTaskClose}
          </button>
        </div>
      </div>
      {error && <ActionAlert error={error} />}
    </form>
  );
}

