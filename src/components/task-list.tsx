import type { Task } from "@/db/schema";
import { TaskItem } from "./task-item";

export function TaskList({ title, tasks, today, empty }: { title: string; tasks: Task[]; today: string; empty?: string }) {
  return (
    <section>
      <h2 className="mb-2 font-semibold">{title} <span className="font-normal text-muted">{tasks.length}</span></h2>
      {tasks.length === 0 ? <p className="text-muted">{empty}</p> : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {tasks.map((task) => <TaskItem key={task.id} task={task} today={today} />)}
        </ul>
      )}
    </section>
  );
}
