import { getMessages } from "@/lib/i18n/server";
import Link from "next/link";
import { getCategories } from "@/lib/categories";
import { and, desc, eq, isNull } from "drizzle-orm";
import { MatrixView } from "@/components/matrix-view";
import { ProjectList } from "@/components/project-list";
import { TaskList } from "@/components/task-list";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { getProjects, quietProjects } from "@/lib/projects";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ category?: string; tab?: string }> }) {
  const m = await getMessages();
  const user = await requireUser();
  const { category, tab } = await searchParams;
  const projectsTab = tab === "projects";
  const matrix = tab === "matrix";
  const today = localDate();

  const views = [
    { label: m.labels.inbox, href: "/inbox", active: !projectsTab && !matrix },
    { label: m.projects.tab, href: "/inbox?tab=projects", active: projectsTab },
    { label: m.matrix.title, href: "/inbox?tab=matrix", active: matrix },
  ];

  const categories = projectsTab || matrix ? [] : await getCategories(user.id);
  const selected = categories.find(row => row.id === category)?.id;
  const rows = projectsTab
    ? []
    : await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, user.id), isNull(tasks.deletedAt), isNull(tasks.completedAt), ...(matrix ? [] : [isNull(tasks.plannedDate), isNull(tasks.projectId)])))
        .orderBy(desc(tasks.createdAt));
  const [projectRows, quietRows] = projectsTab
    ? await Promise.all([getProjects(user.id), quietProjects(user.id, today)])
    : [[], []];

  const hasCategoryChips = !projectsTab && !matrix && rows.some(row => row.categoryId);

  return (
    <div className={`mx-auto ${matrix ? "max-w-4xl" : "max-w-2xl"} space-y-3 pt-1 min-[960px]:space-y-6 min-[960px]:pt-0`}>
      <header className="min-[960px]:space-y-6">
        <h1 className="sr-only min-[960px]:not-sr-only min-[960px]:border-b min-[960px]:border-line min-[960px]:pb-3 min-[960px]:text-2xl min-[960px]:font-bold min-[960px]:tracking-tight">{m.labels.inbox}</h1>
        <nav aria-label={m.matrix.views} className="flex gap-1 rounded-xl border border-line bg-surface p-1">
          {views.map(view => (
            <Link
              key={view.href}
              href={view.href}
              aria-current={view.active ? "page" : undefined}
              className="flex min-h-11 flex-1 items-center justify-center rounded-lg px-1.5 text-center text-sm whitespace-nowrap text-muted min-[360px]:px-3 aria-[current=page]:bg-surface-2 aria-[current=page]:font-semibold aria-[current=page]:text-accent"
            >
              {view.label}
            </Link>
          ))}
        </nav>
      </header>
      {hasCategoryChips && <nav aria-label={m.AppInboxPage.filterCategory} className="flex max-w-full gap-2 overflow-x-auto pb-1">
        {[{ id: "", name: m.projectLinks.allTasks(rows.length) }, ...categories.filter(category => rows.some(row => row.categoryId === category.id))].map(category => <Link key={category.id} href={category.id ? `/inbox?category=${category.id}` : "/inbox"} aria-current={(selected ?? "") === category.id ? "page" : undefined} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-line px-3 text-sm text-muted aria-[current=page]:border-accent aria-[current=page]:bg-surface-2 aria-[current=page]:text-accent">{category.name}</Link>)}
      </nav>}
      {projectsTab ? (
        <ProjectList projects={projectRows} quietIds={quietRows.map(row => row.id)} today={today} />
      ) : matrix ? (
        <MatrixView tasks={rows} today={today} />
      ) : (
        <TaskList
          title={m.AppInboxPage.noPlannedDay}
          hideHeading
          hideCount={hasCategoryChips}
          tasks={selected ? rows.filter(row => row.categoryId === selected) : rows}
          today={today}
          empty={m.AppInboxPage.empty}
        />
      )}
    </div>
  );
}
