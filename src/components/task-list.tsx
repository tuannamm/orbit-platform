"use client";

import { EmptyState } from "@/components/empty-state";
import { useMessages } from "@/lib/i18n/provider";

import type { Task } from "@/db/schema";
import { TaskItem } from "./task-item";

export function TaskList({
  title,
  tasks,
  today,
  listDate,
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
  listDate?: string;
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
        {description && <p className="flex-1 text-xs text-muted text-balance sm:text-sm">{description}</p>}
        {!hideCount && <span className="bloc-count">{countLabel ?? m.common.tasks(tasks.length)}</span>}
      </div>
      {tasks.length === 0 ? (
        empty ? (
          <EmptyState label={empty} />
        ) : null
      ) : (
        <ul className="divide-y divide-line overflow-clip rounded-xl border border-line bg-surface">
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} today={today} listDate={listDate} showProject={showProject} actions={rowActions?.(task)} />
          ))}
        </ul>
      )}
    </section>
  );
}
