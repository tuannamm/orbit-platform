import type { Task } from "@/db/schema";
import { TaskItem } from "./task-item";

export function TaskList({
  title,
  tasks,
  today,
  empty,
  countLabel,
}: {
  title: string;
  tasks: Task[];
  today: string;
  empty?: string;
  countLabel?: string;
}) {
  return (
    <section>
      <div className="bloc-heading-row">
        <h2 className="bloc-heading">{title}</h2>
        <span className="bloc-count">{countLabel ?? `${tasks.length} việc`}</span>
      </div>
      {tasks.length === 0 ? (
        empty ? (
          <p className="border-b border-line bg-surface px-3 py-4 text-sm text-muted">{empty}</p>
        ) : null
      ) : (
        <ul className="divide-y divide-line border-b border-line bg-surface">
          {tasks.map((task) => (
            <TaskItem key={task.id} task={task} today={today} />
          ))}
        </ul>
      )}
    </section>
  );
}
