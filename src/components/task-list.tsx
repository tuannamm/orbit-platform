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
  showProject = true,
  hideHeading = false,
  hideCount = false,
}: {
  title: string;
  tasks: Task[];
  today: string;
  empty?: string;
  countLabel?: string;
  rowActions?: (task: Task) => React.ReactNode;
  description?: string;
  showProject?: boolean;
  hideHeading?: boolean;
  hideCount?: boolean;
}) {
  const m = useMessages();
  return (
    <section>
      <div className={hideHeading && hideCount ? "sr-only" : "bloc-heading-row"}>
        <h2 className={hideHeading ? "sr-only" : "bloc-heading"}>{title}</h2>
        {!hideCount && <span className="bloc-count">{countLabel ?? m.common.tasks(tasks.length)}</span>}
      </div>
      {description && <p className="mb-2 text-sm text-muted">{description}</p>}
      {tasks.length === 0 ? (
        empty ? (
          <p className="rounded-xl border border-line bg-surface px-4 py-4 text-sm text-muted">{empty}</p>
        ) : null
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} today={today} showProject={showProject} actions={rowActions?.(task)} />
          ))}
        </ul>
      )}
    </section>
  );
}
