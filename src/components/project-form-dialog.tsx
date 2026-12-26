"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { addProject, updateProject } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { CategoryPicker } from "@/components/category-picker";
import { DatePickerField } from "@/components/date-picker";
import { useMessages } from "@/lib/i18n/provider";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import type { Project } from "@/lib/projects";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";

function ProjectFormDialogInner({
  project,
  today,
  onClose,
  onSaved,
}: {
  project?: Project;
  today: string;
  onClose: () => void;
  onSaved: (project?: Project) => void;
}) {
  const m = useMessages();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const flight = useRef(false);

  const [name, setName] = useState(project?.name ?? "");
  const [goal, setGoal] = useState(project?.goal ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(project?.categoryId ?? null);
  const [dueDate, setDueDate] = useState<string | null>(project?.dueDate ?? null);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    nameRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  function close() {
    if (pending) return;
    onClose();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError({ message: "projectNameLength", unauthenticated: false });
      nameRef.current?.focus();
      return;
    }

    const form = new FormData();
    form.set("name", trimmed);
    form.set("goal", goal.trim());
    form.set("categoryId", categoryId ?? "");
    form.set("dueDate", dueDate ?? "");

    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        if (project) {
          const result = await callTaskAction(() => updateProject(project.id, form), ACTION_ERROR.save);
          if (!result.ok) {
            setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
            return;
          }
          onSaved();
        } else {
          const result = await callTaskAction(() => addProject(form), ACTION_ERROR.save);
          if (!result.ok) {
            setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
            return;
          }
          onSaved(result.data.project);
        }
      } finally {
        flight.current = false;
      }
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className="m-auto max-h-[92dvh] w-[min(calc(100vw-1.5rem),28rem)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50"
    >
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-bold text-ink">
            {project ? m.projects.editProject : m.projects.newProject}
          </h2>
          <button
            type="button"
            className="button button-quiet px-3"
            disabled={pending}
            onClick={close}
          >
            {m.projects.close}
          </button>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          {m.projects.name}
          <input
            ref={nameRef}
            className="field font-normal"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            disabled={pending}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          {m.projects.goal}
          <textarea
            className="field min-h-20 font-normal"
            name="goal"
            rows={2}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            maxLength={300}
            placeholder={m.projects.goalPlaceholder}
            disabled={pending}
          />
        </label>

        <CategoryPicker
          value={categoryId}
          onChange={setCategoryId}
          disabled={pending}
        />

        <DatePickerField
          name="dueDate"
          label={m.projects.dueDate}
          title={m.projects.chooseDueDate}
          value={dueDate}
          today={today}
          loadCounts={loadMonthCountsClient}
          onChange={(next) => setDueDate(next)}
        />

        {error && <ActionAlert error={error} />}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="button button-quiet" disabled={pending} onClick={close}>
            {m.projects.cancel}
          </button>
          <button type="submit" className="button button-primary" disabled={pending}>
            {pending ? m.projects.saving : project ? m.projects.save : m.projects.create}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function ProjectFormDialog({
  open,
  project,
  today,
  onClose,
  onSaved,
}: {
  open: boolean;
  project?: Project;
  today: string;
  onClose: () => void;
  onSaved: (project?: Project) => void;
}) {
  if (!open) return null;
  return (
    <ProjectFormDialogInner
      key={project?.id ?? "new"}
      project={project}
      today={today}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
