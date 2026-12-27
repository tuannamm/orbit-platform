"use client";

import { EmptyState } from "@/components/empty-state";
import { clock } from "@/lib/course";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  addStage,
  deleteProject,
  deleteStage,
  finishProject,
  moveProjectTask,
  moveStage,
  pauseProject,
  renameStage,
  reopenProject,
  restoreProject,
} from "@/app/actions";
import { ActionAlert, type InlineError, withReminderWarning } from "@/components/action-alert";
import { useCategories } from "@/components/category-store";
import { useProjectDrag } from "./project-drag";
import { InlineAddTask } from "./project-add-task";
import { ProjectDetailDialogs, type ProjectClosePrompt } from "./project-detail-dialogs";
import { ProjectFormDialog } from "@/components/project-form-dialog";
import { TaskItem } from "@/components/task-item";
import { useUndo } from "@/components/undo-toast";
import type { Task } from "@/db/schema";
import { formatShortTaskDate } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import type { OpenTaskChoice, ProjectDetail, ProjectUndo, Stage } from "@/lib/projects";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";

const STAGE_LIMIT = 20;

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

function MoreIcon() {
  return (
    <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      className={`size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ProjectDetailView({
  project,
  today,
}: {
  project: ProjectDetail;
  today: string;
}) {
  const m = useMessages();
  const locale = useLocale();
  const router = useRouter();
  const listHref = project.course ? "/projects?tab=courses" : "/projects";
  const categories = useCategories();
  const { notify } = useUndo();

  const category = project.categoryId ? categories.find((c) => c.id === project.categoryId) : undefined;
  const pct = project.progress.total > 0 ? Math.round((project.progress.done / project.progress.total) * 100) : 0;
  const overdue = project.status === "active" && project.dueDate !== null && project.dueDate < today;
  const openCount = project.openTaskCount;

  const [moveNotice, setMoveNotice] = useState("");
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();
  const flight = useRef(false);

  // Project menu & edit dialog
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const [editOpen, setEditOpen] = useState(false);

  // Open-tasks dialog for finish / delete
  const [openTasksPrompt, setOpenTasksPrompt] = useState<ProjectClosePrompt | null>(null);

  // Stage fold state: finished stages start folded
  const [stageExpanded, setStageExpanded] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const stage of project.stages) {
      const allDone = stage.progress.total > 0 && stage.progress.done === stage.progress.total && !stage.tasks.some(t => !t.completedAt);
      initial[stage.id] = !allDone;
    }
    return initial;
  });

  // Add stage inline form
  const [addingStage, setAddingStage] = useState(false);
  const [newStageName, setNewStageName] = useState("");
  const [stageAddError, setStageAddError] = useState<InlineError | null>(null);
  const newStageInputRef = useRef<HTMLInputElement>(null);

  // Stage rename in place
  const [renamingStageId, setRenamingStageId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<InlineError | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  // Stage menu dialog (single shared dialog)
  const [activeStage, setActiveStage] = useState<{ stage: Stage; index: number } | null>(null);

  // Confirm delete stage dialog
  const [deletingStage, setDeletingStage] = useState<Stage | null>(null);

  // Close project menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function offerUndo(undo: ProjectUndo, message: string) {
    notify(message, async () => {
      const restored = await callTaskAction(() => restoreProject(undo), ACTION_ERROR.save);
      if (!restored.ok) {
        notify(restored.error, undefined, { unauthenticated: restored.code === "unauthenticated" });
        return;
      }
      const base = restored.data.skipped > 0
        ? m.projects.restoredWithSkipped(restored.data.skipped)
        : m.projects.restored;
      notify(withReminderWarning(base, restored.reminderWarning, m.actionAlert.reminderWarning));
      router.refresh();
    });
  }

  function runProjectStatus(action: () => Promise<import("@/lib/tasks").ActionResult>, successMessage: string) {
    if (flight.current) return;
    flight.current = true;
    setError(null);
    setMenuOpen(false);
    startTransition(async () => {
      try {
        const result = await callTaskAction(action, ACTION_ERROR.save);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        notify(successMessage);
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  function requestCloseProject(action: "finish" | "delete") {
    setMenuOpen(false);
    if (openCount > 0) {
      setError(null);
      setOpenTasksPrompt({ action, count: openCount });
      return;
    }
    void executeCloseProject(action);
  }

  function executeCloseProject(action: "finish" | "delete", choice?: OpenTaskChoice) {
    if (flight.current) return;
    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(
          () => (action === "finish" ? finishProject(project.id, choice) : deleteProject(project.id, choice)),
          action === "finish" ? ACTION_ERROR.save : ACTION_ERROR.delete,
        );
        if (!result.ok) {
          if (result.error === "projectOpenTasks") {
            const count = result.params?.count ?? openCount;
            setOpenTasksPrompt({ action, count });
            return;
          }
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        setOpenTasksPrompt(null);
        offerUndo(
          result.data.undo,
          action === "finish" ? m.projects.finished : m.projects.deleted,
        );
        if (action === "delete") {
          router.push(listHref);
        } else {
          router.refresh();
        }
      } finally {
        flight.current = false;
      }
    });
  }

  function submitAddStage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current) return;
    const trimmed = newStageName.trim();
    if (!trimmed) {
      setStageAddError({ message: "projectNameLength", unauthenticated: false });
      newStageInputRef.current?.focus();
      return;
    }
    flight.current = true;
    setStageAddError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(() => addStage(project.id, trimmed), ACTION_ERROR.save);
        if (!result.ok) {
          setStageAddError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        setStageExpanded((prev) => ({ ...prev, [result.data.stage.id]: true }));
        setNewStageName("");
        setAddingStage(false);
        notify(m.projects.stageAdded);
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  function submitRenameStage(event: React.FormEvent<HTMLFormElement>, stageId: string) {
    event.preventDefault();
    if (flight.current) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError({ message: "projectNameLength", unauthenticated: false });
      renameInputRef.current?.focus();
      return;
    }
    flight.current = true;
    setRenameError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(() => renameStage(project.id, stageId, trimmed), ACTION_ERROR.save);
        if (!result.ok) {
          setRenameError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        setRenamingStageId(null);
        notify(m.projects.stageRenamed);
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  function handleMoveStage(stageId: string, direction: "up" | "down") {
    if (flight.current) return;
    flight.current = true;
    setActiveStage(null);
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(() => moveStage(project.id, stageId, direction), ACTION_ERROR.save);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        notify(m.projects.stageMoved);
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  function confirmDeleteStage(stageId: string) {
    if (flight.current) return;
    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(() => deleteStage(project.id, stageId), ACTION_ERROR.delete);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        setDeletingStage(null);
        notify(m.projects.stageDeleted);
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  function handleMoveTask(taskId: string, targetStageId: string | null, position: number) {
    if (flight.current) return;
    setMoveNotice("");
    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(
          () => moveProjectTask(project.id, taskId, targetStageId, position),
          ACTION_ERROR.save,
        );
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        if (targetStageId) setStageExpanded(prev => ({ ...prev, [targetStageId]: true }));
        setMoveNotice(m.projects.taskMoved);
        router.refresh();
      } finally {
        flight.current = false;
      }
    });
  }

  const { reorder, dragging } = useProjectDrag(project, pending, handleMoveTask);

  function renderTaskRow(task: Task, stageId: string | null, index: number) {
    const isNext = project.nextTask?.id === task.id;
    return (
      <TaskItem
        key={task.id}
        task={task}
        today={today}
        showProject={false}
        courseId={project.course ? project.id : undefined}
        badge={
          isNext ? (
            <span className="ml-2 inline-block rounded bg-ok-bg px-1.5 py-0.5 align-middle text-xs font-semibold text-ok-ink">
              {m.projects.nextBadge}
            </span>
          ) : undefined
        }
        reorder={reorder(task, stageId, index)}
      />
    );
  }

  const showUnstaged = dragging || project.unstaged.length > 0 || project.stages.length === 0;
  const statusLabel =
    project.status === "paused"
      ? m.projects.statusPaused
      : project.status === "done"
        ? m.projects.statusDone
        : null;

  return (
    <div className="mx-auto max-w-2xl space-y-2.5 pt-0 min-[960px]:space-y-4">
      <div className="hidden sm:flex items-center justify-between gap-2">
        <Link
          href={listHref}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg pr-3 text-sm font-medium text-muted hover:text-ink"
        >
          <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          {project.course ? m.projects.courses : m.projects.backToList}
        </Link>
      </div>

      <header className="rounded-xl border border-line bg-surface px-2.5 py-2 sm:px-3.5 sm:py-3">
        <div className="flex items-start justify-between gap-1">
          <Link
            href={listHref}
            aria-label={project.course ? m.projects.courses : m.projects.backToList}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink sm:hidden"
          >
            <svg className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
          <div className="min-w-0 flex-1 space-y-0.5 pt-1.5 sm:pt-0">
            <div className="flex items-start gap-2">
              {category && (
                <span
                  aria-hidden="true"
                  className="mt-[0.45rem] size-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: `var(--cat-${category.color})` }}
                />
              )}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <h1 className="min-w-0 wrap-anywhere text-xl leading-tight font-bold tracking-tight text-ink">
                  {project.name}
                </h1>
                {statusLabel && (
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${
                      project.status === "done" ? "bg-ok-bg text-ok-ink" : "bg-surface-2 text-muted"
                    }`}
                  >
                    {statusLabel}
                  </span>
                )}
              </div>
            </div>
            {project.course && <p className="text-sm text-muted">
              {m.projects.course} · {clock([...project.unstaged, ...project.stages.flatMap(stage => stage.tasks)]
                .reduce((sum, task) => sum + (task.videoSeconds ?? 0), 0))}
            </p>}
            {project.goal && (
              <p className="wrap-anywhere text-sm text-muted">{project.goal}</p>
            )}
          </div>

          <div ref={menuRef} className="relative shrink-0">
            <button
              ref={menuTriggerRef}
              type="button"
              aria-label={m.projects.actions}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex size-11 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
            >
              <MoreIcon />
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label={m.projects.actions}
                className="absolute right-0 z-30 mt-1 min-w-44 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="flex min-h-11 w-full cursor-pointer items-center px-3.5 text-left text-sm text-ink hover:bg-surface-2"
                  onClick={() => {
                    setMenuOpen(false);
                    setEditOpen(true);
                  }}
                >
                  {m.projects.edit}
                </button>
                {project.status === "active" && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={pending}
                    className="flex min-h-11 w-full cursor-pointer items-center px-3.5 text-left text-sm text-ink hover:bg-surface-2 disabled:opacity-50"
                    onClick={() => runProjectStatus(() => pauseProject(project.id), m.projects.paused)}
                  >
                    {m.projects.pause}
                  </button>
                )}
                {project.status === "paused" && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={pending}
                    className="flex min-h-11 w-full cursor-pointer items-center px-3.5 text-left text-sm text-ink hover:bg-surface-2 disabled:opacity-50"
                    onClick={() => runProjectStatus(() => reopenProject(project.id), m.projects.reopened)}
                  >
                    {m.projects.resume}
                  </button>
                )}
                {project.status !== "done" ? (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={pending}
                    className="flex min-h-11 w-full cursor-pointer items-center px-3.5 text-left text-sm text-ink hover:bg-surface-2 disabled:opacity-50"
                    onClick={() => requestCloseProject("finish")}
                  >
                    {m.projects.finish}
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={pending}
                    className="flex min-h-11 w-full cursor-pointer items-center px-3.5 text-left text-sm text-ink hover:bg-surface-2 disabled:opacity-50"
                    onClick={() => runProjectStatus(() => reopenProject(project.id), m.projects.reopened)}
                  >
                    {m.projects.reopen}
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={pending}
                  className="flex min-h-11 w-full cursor-pointer items-center px-3.5 text-left text-sm text-danger hover:bg-danger-bg disabled:opacity-50"
                  onClick={() => requestCloseProject("delete")}
                >
                  {m.projects.delete}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <div
              className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2"
              role="progressbar"
              aria-valuenow={project.progress.done}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, project.progress.total)}
              aria-label={m.projects.progressLabel(project.progress.done, project.progress.total)}
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="shrink-0 text-xs font-medium tabular-nums">
              {project.progress.done}/{project.progress.total}
            </span>
          </div>
          {project.dueDate && (
            <span className={`inline-flex shrink-0 items-center gap-1 tabular-nums ${overdue ? "font-semibold text-warn-ink" : ""}`}>
              <FlagIcon />
              <span className="sr-only">
                {m.projects.dueLabel(formatShortTaskDate(project.dueDate, today, locale), overdue)}
              </span>
              <span aria-hidden="true">{formatShortTaskDate(project.dueDate, today, locale)}</span>
            </span>
          )}
        </div>
      </header>

      {error && <ActionAlert error={error} />}

      <span role="status" className="sr-only">{moveNotice}</span>
      <span id="project-drag-hint" className="sr-only">{m.projects.dragHint}</span>
      {project.stages.map((stage, stageIndex) => {
        const defaultExpanded = !(stage.progress.total > 0 && stage.progress.done === stage.progress.total && !stage.tasks.some(t => !t.completedAt));
        const expanded = stageExpanded[stage.id] ?? defaultExpanded;
        const renaming = renamingStageId === stage.id;

        return (
          <section
            key={stage.id}
            data-project-stage={stage.id}
            className="overflow-clip rounded-xl border border-line bg-surface"
          >
            <div className="flex items-center gap-1 pr-1">
              {renaming ? (
                <form
                  noValidate
                  onSubmit={(event) => submitRenameStage(event, stage.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && !pending) {
                      event.preventDefault();
                      setRenamingStageId(null);
                      setRenameError(null);
                    }
                  }}
                  className="flex min-w-0 flex-1 flex-col gap-2 px-3 py-2"
                >
                  <div className="flex gap-2">
                    <input
                      ref={renameInputRef}
                      className="field min-w-0 flex-1"
                      aria-label={m.projects.stageName}
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      maxLength={80}
                      disabled={pending}
                    />
                    <button type="submit" className="button button-primary px-3" disabled={pending}>
                      {m.projects.save}
                    </button>
                    <button
                      type="button"
                      className="button button-quiet px-3"
                      disabled={pending}
                      onClick={() => {
                        setRenamingStageId(null);
                        setRenameError(null);
                      }}
                    >
                      {m.projects.cancel}
                    </button>
                  </div>
                  {renameError && <ActionAlert error={renameError} />}
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setStageExpanded((prev) => ({ ...prev, [stage.id]: !expanded }))}
                    className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 px-3 py-2 text-left hover:bg-surface-2"
                  >
                    <ChevronIcon expanded={expanded} />
                    <span className="min-w-0 flex-1 wrap-anywhere text-sm font-semibold text-ink">
                      {stage.name}
                    </span>
                    <span className="shrink-0 text-xs font-medium text-muted tabular-nums">
                      {stage.progress.done}/{stage.progress.total}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={m.projects.stageActions(stage.name)}
                    disabled={pending}
                    onClick={() => setActiveStage({ stage, index: stageIndex })}
                    className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
                  >
                    <MoreIcon />
                  </button>
                </>
              )}
            </div>

            {expanded && (
              <div className="border-t border-line">
                {stage.tasks.length === 0 ? (
                  <EmptyState compact label={m.projects.emptyStage} />
                ) : (
                  <ul className="divide-y divide-line">
                    {stage.tasks.map((task, idx) =>
                      renderTaskRow(task, stage.id, idx),
                    )}
                  </ul>
                )}
                <InlineAddTask course={project.course} projectId={project.id} stageId={stage.id} />
              </div>
            )}
          </section>
        );
      })}

      {showUnstaged && (
        <section data-project-stage="" className="overflow-clip rounded-xl border border-line bg-surface">
          {project.stages.length > 0 && (
            <div className="flex min-h-11 items-center justify-between gap-2 px-3.5 py-2">
              <h2 className="text-sm font-semibold text-muted">{m.projects.unstaged}</h2>
              <span className="text-xs font-medium text-muted tabular-nums">
                {project.unstagedProgress.done}/{project.unstagedProgress.total}
              </span>
            </div>
          )}
          <div className={project.stages.length > 0 ? "border-t border-line" : ""}>
            {project.unstaged.length === 0 ? (
              <EmptyState compact label={dragging ? m.projects.emptyStage : m.projects.emptyProject} />
            ) : (
              <ul className="divide-y divide-line">
                {project.unstaged.map((task, idx) =>
                  renderTaskRow(task, null, idx),
                )}
              </ul>
            )}
            <InlineAddTask course={project.course}
              projectId={project.id}
              stageId={null}
              defaultOpen={project.stages.length === 0 && project.unstaged.length === 0}
            />
          </div>
        </section>
      )}

      <section className="pt-1">
        {addingStage ? (
          <form
            noValidate
            onSubmit={submitAddStage}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !pending) {
                event.preventDefault();
                setAddingStage(false);
                setStageAddError(null);
              }
            }}
            className="space-y-2 rounded-xl border border-line bg-surface p-3"
          >
            <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
              {m.projects.stageName}
              <input
                ref={newStageInputRef}
                className="field font-normal"
                name="stageName"
                value={newStageName}
                onChange={(event) => setNewStageName(event.target.value)}
                maxLength={80}
                placeholder={m.projects.stageNamePlaceholder}
                disabled={pending}
              />
            </label>
            {stageAddError && <ActionAlert error={stageAddError} />}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="button button-primary" disabled={pending}>
                {m.projects.addStage}
              </button>
              <button
                type="button"
                className="button button-quiet"
                disabled={pending}
                onClick={() => {
                  setAddingStage(false);
                  setStageAddError(null);
                }}
              >
                {m.projects.cancel}
              </button>
            </div>
          </form>
        ) : project.stages.length >= (project.course ? 100 : STAGE_LIMIT) ? (
          <p className="text-sm text-muted">{project.course ? m.projects.courseLimit : m.projects.stageLimitReached}</p>
        ) : (
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              setAddingStage(true);
              setStageAddError(null);
              requestAnimationFrame(() => newStageInputRef.current?.focus());
            }}
          >
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            {m.projects.addStage}
          </button>
        )}
      </section>

      <ProjectFormDialog
        open={editOpen}
        project={project}
        today={today}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          notify(m.projects.updated);
          router.refresh();
        }}
      />

      <ProjectDetailDialogs
        project={project} pending={pending} error={error}
        openTasksPrompt={openTasksPrompt} setOpenTasksPrompt={setOpenTasksPrompt}
        activeStage={activeStage} setActiveStage={setActiveStage}
        deletingStage={deletingStage} setDeletingStage={setDeletingStage}
        executeCloseProject={executeCloseProject} handleMoveStage={handleMoveStage}
        confirmDeleteStage={confirmDeleteStage}
        onRenameStage={stage => {
          setRenamingStageId(stage.id);
          setRenameValue(stage.name);
          setRenameError(null);
          requestAnimationFrame(() => renameInputRef.current?.focus());
        }}
      />
    </div>
  );
}
