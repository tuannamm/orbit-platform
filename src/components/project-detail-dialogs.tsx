"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { ActionAlert, type InlineError } from "./action-alert";
import { useMessages } from "@/lib/i18n/provider";
import type { Task } from "@/db/schema";
import type { OpenTaskChoice, ProjectDetail, Stage } from "@/lib/projects";

export type ProjectClosePrompt = { action: "finish" | "delete"; count: number };
export type MovingProjectTask = { task: Task; stageId: string | null; index: number; groupLength: number };

function ProjectDialog({ open, labelledBy, onClose, busy, className, children }: {
  open: boolean; labelledBy: string; onClose: () => void; busy: boolean; className: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Sync dialogs
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]")?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} aria-labelledby={labelledBy}
    onClick={event => { if (event.target === ref.current && !busy) onClose(); }}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    className={`m-auto overflow-y-auto rounded-xl border border-line bg-surface p-4 text-ink backdrop:bg-black/50 ${className}`}>
    {children}
  </dialog>;
}

export function ProjectDetailDialogs({ project, pending, error, openTasksPrompt, setOpenTasksPrompt,
  activeStage, setActiveStage, deletingStage, setDeletingStage, movingTask, setMovingTask,
  executeCloseProject, handleMoveStage, confirmDeleteStage, handleMoveTask, onRenameStage,
}: {
  project: ProjectDetail;
  pending: boolean;
  error: InlineError | null;
  openTasksPrompt: ProjectClosePrompt | null;
  setOpenTasksPrompt: (value: ProjectClosePrompt | null) => void;
  activeStage: { stage: Stage; index: number } | null;
  setActiveStage: (value: { stage: Stage; index: number } | null) => void;
  deletingStage: Stage | null;
  setDeletingStage: (value: Stage | null) => void;
  movingTask: MovingProjectTask | null;
  setMovingTask: (value: MovingProjectTask | null) => void;
  executeCloseProject: (action: "finish" | "delete", choice?: OpenTaskChoice) => void;
  handleMoveStage: (id: string, direction: "up" | "down") => void;
  confirmDeleteStage: (id: string) => void;
  handleMoveTask: (id: string, stage: string | null, position: number) => void;
  onRenameStage: (stage: Stage) => void;
}) {
  const m = useMessages();
  const openTasksTitleId = useId();
  const stageDialogTitleId = useId();
  const deleteStageTitleId = useId();
  const taskDialogTitleId = useId();
  return <>
      {/* Finish / Delete with open tasks */}
      <ProjectDialog open={Boolean(openTasksPrompt)} labelledBy={openTasksTitleId} onClose={() => setOpenTasksPrompt(null)} busy={pending} className="max-h-[90dvh] w-[min(calc(100vw-1.5rem),28rem)]">
        {openTasksPrompt && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h2 id={openTasksTitleId} className="text-lg font-bold text-ink">
                {openTasksPrompt.action === "finish"
                  ? m.projects.openTasksTitleFinish
                  : m.projects.openTasksTitleDelete}
              </h2>
              <p className="text-sm text-muted">
                {m.projects.openTasksBody(openTasksPrompt.count)}
              </p>
            </div>
            {error && <ActionAlert error={error} />}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={pending}
                className="button button-primary w-full"
                onClick={() => executeCloseProject(openTasksPrompt.action, "detach")}
              >
                {m.projects.keepOrdinary}
              </button>
              <button
                type="button"
                disabled={pending}
                className="button button-danger w-full"
                onClick={() => executeCloseProject(openTasksPrompt.action, "delete")}
              >
                {m.projects.deleteToo}
              </button>
              <button
                data-dialog-initial-focus=""
                type="button"
                disabled={pending}
                className="button button-quiet w-full"
                onClick={() => setOpenTasksPrompt(null)}
              >
                {m.projects.cancel}
              </button>
            </div>
          </div>
        )}
      </ProjectDialog>

      {/* Stage actions dialog */}
      <ProjectDialog open={Boolean(activeStage)} labelledBy={stageDialogTitleId} onClose={() => setActiveStage(null)} busy={false} className="max-h-[90dvh] w-[min(calc(100vw-1.5rem),24rem)]">
        {activeStage && (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h2 id={stageDialogTitleId} className="wrap-anywhere text-base font-bold text-ink">
                {activeStage.stage.name}
              </h2>
              <button
                type="button"
                className="button button-quiet px-3"
                onClick={() => setActiveStage(null)}
              >
                {m.projects.close}
              </button>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="button button-quiet w-full justify-start"
                onClick={() => {
                  onRenameStage(activeStage.stage);
                  setActiveStage(null);
                }}
              >
                {m.projects.renameStage}
              </button>
              <button
                type="button"
                disabled={pending || activeStage.index === 0}
                className="button button-quiet w-full justify-start"
                onClick={() => handleMoveStage(activeStage.stage.id, "up")}
              >
                {m.projects.moveUp}
              </button>
              <button
                type="button"
                disabled={pending || activeStage.index === project.stages.length - 1}
                className="button button-quiet w-full justify-start"
                onClick={() => handleMoveStage(activeStage.stage.id, "down")}
              >
                {m.projects.moveDown}
              </button>
              <button
                type="button"
                disabled={pending}
                className="button button-danger w-full justify-start"
                onClick={() => {
                  const target = activeStage.stage;
                  setActiveStage(null);
                  setDeletingStage(target);
                }}
              >
                {m.projects.deleteStage}
              </button>
            </div>
          </div>
        )}
      </ProjectDialog>

      {/* Confirm delete stage */}
      <ProjectDialog open={Boolean(deletingStage)} labelledBy={deleteStageTitleId} onClose={() => setDeletingStage(null)} busy={pending} className="max-h-[90dvh] w-[min(calc(100vw-1.5rem),26rem)]">
        {deletingStage && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h2 id={deleteStageTitleId} className="wrap-anywhere text-lg font-bold text-ink">
                {m.projects.deleteStageTitle(deletingStage.name)}
              </h2>
              <p className="text-sm text-muted">{m.projects.deleteStageBody}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={pending}
                className="button button-quiet"
                onClick={() => setDeletingStage(null)}
              >
                {m.projects.cancel}
              </button>
              <button
                type="button"
                disabled={pending}
                className="button button-danger"
                onClick={() => confirmDeleteStage(deletingStage.id)}
              >
                {m.projects.deleteStage}
              </button>
            </div>
          </div>
        )}
      </ProjectDialog>

      {/* Task move dialog */}
      <ProjectDialog open={Boolean(movingTask)} labelledBy={taskDialogTitleId} onClose={() => setMovingTask(null)} busy={false} className="max-h-[85dvh] w-[min(calc(100vw-1.5rem),26rem)]">
        {movingTask && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 id={taskDialogTitleId} className="text-base font-bold text-ink">
                  {m.projects.moveTaskTitle}
                </h2>
                <p className="truncate text-sm text-muted">{movingTask.task.title}</p>
              </div>
              <button
                type="button"
                className="button button-quiet px-3"
                onClick={() => setMovingTask(null)}
              >
                {m.projects.close}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pending || movingTask.index === 0}
                className="button button-quiet w-full"
                onClick={() =>
                  handleMoveTask(movingTask.task.id, movingTask.stageId, movingTask.index - 1)
                }
              >
                {m.projects.moveUp}
              </button>
              <button
                type="button"
                disabled={pending || movingTask.index >= movingTask.groupLength - 1}
                className="button button-quiet w-full"
                onClick={() =>
                  handleMoveTask(movingTask.task.id, movingTask.stageId, movingTask.index + 1)
                }
              >
                {m.projects.moveDown}
              </button>
            </div>

            <div className="space-y-2 border-t border-line pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                {m.projects.moveToStage}
              </h3>
              <div className="flex flex-col gap-1.5">
                {project.stages.map((stage) => {
                  const isCurrent = movingTask.stageId === stage.id;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      disabled={pending || isCurrent}
                      aria-current={isCurrent ? "true" : undefined}
                      className="button button-quiet w-full justify-between text-left"
                      onClick={() => handleMoveTask(movingTask.task.id, stage.id, stage.tasks.length)}
                    >
                      <span className="min-w-0 truncate">{stage.name}</span>
                      {isCurrent && (
                        <span className="shrink-0 text-xs font-normal text-muted">
                          {m.projects.currentStage}
                        </span>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={pending || movingTask.stageId === null}
                  aria-current={movingTask.stageId === null ? "true" : undefined}
                  className="button button-quiet w-full justify-between text-left"
                  onClick={() => handleMoveTask(movingTask.task.id, null, project.unstaged.length)}
                >
                  <span>{m.projects.unstaged}</span>
                  {movingTask.stageId === null && (
                    <span className="shrink-0 text-xs font-normal text-muted">
                      {m.projects.currentStage}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </ProjectDialog>
  </>;
}
