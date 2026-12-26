"use client";

import { useMessages } from "@/lib/i18n/provider";

import type { Task } from "@/db/schema";
import { TaskItem } from "./task-item";

export function TaskList({
  title,
  tasks,
  today,
  empty,
  countLabel,
  rowActions,
  description,
}: {
  title: string;
  tasks: Task[];
  today: string;
  empty?: string;
  countLabel?: string;
  rowActions?: (task: Task) => React.ReactNode;
  description?: string;
}) {
  const m = useMessages();
  return (
    <section>
      <div className="bloc-heading-row">
        <h2 className="bloc-heading">{title}</h2>
        <span className="bloc-count">{countLabel ?? m.common.tasks(tasks.length)}</span>
      </div>
      {description && <p className="mb-2 text-sm text-muted">{description}</p>}
      {tasks.length === 0 ? (
        empty ? (
          <p className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-muted">{empty}</p>
        ) : null
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} today={today} actions={rowActions?.(task)} />
          ))}
        </ul>
      )}
    </section>
  );
}
