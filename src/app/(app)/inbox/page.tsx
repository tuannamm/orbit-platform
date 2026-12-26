import { getMessages } from "@/lib/i18n/server";
import Link from "next/link";
import { getCategories } from "@/lib/categories";
import { and, desc, eq, isNull } from "drizzle-orm";
import { MatrixView } from "@/components/matrix-view";
import { TaskList } from "@/components/task-list";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ category?: string; tab?: string }> }) {
  const m = await getMessages();
  const user = await requireUser();
  const { category, tab } = await searchParams;
  const matrix = tab === "matrix";
  const categories = matrix ? [] : await getCategories(user.id);
  const selected = categories.find(row => row.id === category)?.id;
  const rows = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, user.id), isNull(tasks.deletedAt), isNull(tasks.completedAt), ...(matrix ? [] : [isNull(tasks.plannedDate), isNull(tasks.projectId)])))
    .orderBy(desc(tasks.createdAt));

  return (
    <div className={`mx-auto ${matrix ? "max-w-4xl" : "max-w-2xl"} space-y-4 pt-2 min-[960px]:space-y-6 min-[960px]:pt-0`}>
      <header className="min-[960px]:space-y-6">
        <h1 className="sr-only min-[960px]:not-sr-only min-[960px]:border-b min-[960px]:border-line min-[960px]:pb-3 min-[960px]:text-2xl min-[960px]:font-bold min-[960px]:tracking-tight">{m.labels.inbox}</h1>
      <nav aria-label={m.matrix.views} className="flex gap-1 rounded-xl border border-line bg-surface p-1">
        {[{ label: m.labels.inbox, href: "/inbox", active: !matrix }, { label: m.matrix.title, href: "/inbox?tab=matrix", active: matrix }].map(view => <Link key={view.href} href={view.href} aria-current={view.active ? "page" : undefined} className="flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm text-muted aria-[current=page]:bg-surface-2 aria-[current=page]:font-semibold aria-[current=page]:text-accent">{view.label}</Link>)}
      </nav>
      </header>
      {!matrix && rows.some(row => row.categoryId) && <nav aria-label={m.AppInboxPage.filterCategory} className="flex max-w-full gap-2 overflow-x-auto pb-1">
        {[{ id: "", name: m.AppInboxPage.allCategories }, ...categories.filter(category => rows.some(row => row.categoryId === category.id))].map(category => <Link key={category.id} href={category.id ? `/inbox?category=${category.id}` : "/inbox"} aria-current={(selected ?? "") === category.id ? "page" : undefined} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-line px-3 text-sm text-muted aria-[current=page]:border-accent aria-[current=page]:bg-surface-2 aria-[current=page]:text-accent">{category.name}</Link>)}
      </nav>}
      {matrix ? <MatrixView tasks={rows} today={localDate()} /> : <TaskList
        title={m.AppInboxPage.noPlannedDay}
        tasks={selected ? rows.filter(row => row.categoryId === selected) : rows}
        today={localDate()}
        empty={m.AppInboxPage.empty}
      />}
    </div>
  );
}
