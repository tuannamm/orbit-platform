import { getMessages } from "@/lib/i18n/server";
import Link from "next/link";
import { getCategories } from "@/lib/categories";
import { and, desc, eq, isNull } from "drizzle-orm";
import { TaskList } from "@/components/task-list";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const m = await getMessages();
  const user = await requireUser();
  const categories = await getCategories(user.id);
  const { category } = await searchParams;
  const selected = categories.find(row => row.id === category)?.id;
  const rows = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, user.id), isNull(tasks.deletedAt), isNull(tasks.completedAt), isNull(tasks.plannedDate), isNull(tasks.projectId)))
    .orderBy(desc(tasks.createdAt));

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="border-b border-line pb-3">
        <h1 className="text-2xl font-bold tracking-tight">{m.labels.inbox}</h1>
      </header>
      {rows.some(row => row.categoryId) && <nav aria-label={m.AppInboxPage.filterCategory} className="flex max-w-full gap-2 overflow-x-auto pb-1">
        {[{ id: "", name: m.AppInboxPage.allCategories }, ...categories.filter(category => rows.some(row => row.categoryId === category.id))].map(category => <Link key={category.id} href={category.id ? `/inbox?category=${category.id}` : "/inbox"} aria-current={(selected ?? "") === category.id ? "page" : undefined} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-line px-3 text-sm text-muted aria-[current=page]:border-accent aria-[current=page]:bg-surface-2 aria-[current=page]:text-accent">{category.name}</Link>)}
      </nav>}
      <TaskList
        title={m.AppInboxPage.noPlannedDay}
        tasks={selected ? rows.filter(row => row.categoryId === selected) : rows}
        today={localDate()}
        empty={m.AppInboxPage.empty}
      />
    </div>
  );
}
