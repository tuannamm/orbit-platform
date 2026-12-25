"use client";

import { useState, useTransition } from "react";
import { deleteTask, planToday, setTaskDone, updateTask } from "@/app/actions";
import type { Task } from "@/db/schema";
import {
  ACTION_ERROR,
  type ActionResult,
  callTaskAction,
  formatDate,
  NOTES_MAX,
  TITLE_MAX,
} from "@/lib/tasks";

type TaskError = { source: "row" | "form"; message: string; unauthenticated: boolean };

function ActionAlert({ error, className }: { error: TaskError; className: string }) {
  return (
    <p role="alert" className={className}>
      {error.message}
      {error.unauthenticated && (
        <>
          {" "}
          <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
            Đăng nhập ở tab mới
          </a>
        </>
      )}
    </p>
  );
}

export function TaskItem({ task, today }: { task: Task; today: string }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<TaskError | null>(null);
  const [pending, startTransition] = useTransition();
  const done = task.completedAt !== null;
  const late = !done && task.dueDate !== null && task.dueDate < today;

  function handleRowAction(action: () => Promise<ActionResult>) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await callTaskAction(action, ACTION_ERROR.update);
      if (!result.ok) {
        setError({
          source: "row",
          message: result.error,
          unauthenticated: result.code === "unauthenticated",
        });
      }
    });
  }

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await callTaskAction(() => updateTask(task.id, form), ACTION_ERROR.save);
      if (!result.ok) {
        setError({
          source: "form",
          message: result.error,
          unauthenticated: result.code === "unauthenticated",
        });
        return;
      }
      startTransition(() => setEditing(false));
    });
  }

  function handleDelete() {
    if (pending || !confirm(`Xóa "${task.title}"?`)) return;
    setError(null);
    startTransition(async () => {
      const result = await callTaskAction(() => deleteTask(task.id), ACTION_ERROR.delete);
      if (!result.ok) {
        setError({
          source: "form",
          message: result.error,
          unauthenticated: result.code === "unauthenticated",
        });
      }
    });
  }

  return (
    <li className={pending ? "opacity-60" : undefined}>
      <div className="flex items-center gap-1 pr-2">
        <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            aria-label={`Xong: ${task.title}`}
            checked={done}
            disabled={pending}
            onChange={() => handleRowAction(() => setTaskDone(task.id, !done))}
          />
        </label>
        <button
          type="button"
          className="min-h-11 min-w-0 flex-1 cursor-pointer py-2 text-left"
          aria-expanded={editing}
          onClick={() => {
            setError(null);
            setEditing(!editing);
          }}
        >
          <span className={`block break-words ${done ? "text-muted line-through" : ""}`}>{task.title}</span>
          {(task.plannedDate || task.dueDate) && (
            <span className="flex flex-wrap gap-x-3 text-sm text-muted">
              {task.plannedDate && task.plannedDate !== today && <span>Làm {formatDate(task.plannedDate)}</span>}
              {task.dueDate && <span className={late ? "text-danger" : undefined}>Hạn {formatDate(task.dueDate)}</span>}
            </span>
          )}
        </button>
        {!done && task.plannedDate !== today && (
          <button
            type="button"
            className="button text-accent"
            disabled={pending}
            aria-label={`Làm hôm nay: ${task.title}`}
            onClick={() => handleRowAction(() => planToday(task.id))}
          >
            Hôm nay
          </button>
        )}
      </div>
      {error?.source === "row" && <ActionAlert error={error} className="px-3 pb-3 text-sm text-danger" />}
      {editing && (
        <form className="flex flex-col gap-3 p-3" noValidate onSubmit={handleSave}>
          <label className="flex flex-col gap-1 text-sm">
            Tên việc
            <input
              className="field"
              name="title"
              defaultValue={task.title}
              maxLength={TITLE_MAX}
              aria-required="true"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Ngày làm
              <input className="field" name="plannedDate" type="date" defaultValue={task.plannedDate ?? ""} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Hạn chót
              <input className="field" name="dueDate" type="date" defaultValue={task.dueDate ?? ""} />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Ghi chú
            <textarea className="field" name="notes" rows={4} defaultValue={task.notes} maxLength={NOTES_MAX} />
          </label>
          {error?.source === "form" && <ActionAlert error={error} className="text-sm text-danger" />}
          <div className="flex justify-between gap-2">
            <button type="submit" className="button button-primary" disabled={pending}>
              Lưu thay đổi
            </button>
            <button type="button" className="button text-danger" disabled={pending} onClick={handleDelete}>
              Xóa việc
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
