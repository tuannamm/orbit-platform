import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { projects, projectStages } from "@/db/schema";
import { ProjectProvider } from "@/components/project-store";
import { getMessages } from "@/lib/i18n/server";
import { CategoryProvider } from "@/components/category-store";
import { getCategories } from "@/lib/categories";
import { AppRefresh } from "@/components/app-refresh";
import { DraftProvider } from "@/components/draft-store";
import { BottomNav, TopNav } from "@/components/nav";
import { OrphanedDrafts } from "@/components/orphaned-drafts";
import { QuickAdd } from "@/components/quick-add";
import { ReminderRefresh } from "@/components/reminder-settings";
import { UndoProvider } from "@/components/undo-toast";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

// Allow bounded post-response reminder retries for pages and their server actions.
export const maxDuration = 60;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const m = await getMessages();
  const today = localDate();
  const [categories, projectRows, stageRows] = await Promise.all([
    getCategories(user.id),
    db.select({ id: projects.id, name: projects.name, course: projects.course, status: projects.status }).from(projects)
      .where(and(eq(projects.userId, user.id), isNull(projects.deletedAt))).orderBy(projects.position, projects.id),
    db.select({ id: projectStages.id, name: projectStages.name, projectId: projectStages.projectId }).from(projectStages)
      .innerJoin(projects, eq(projectStages.projectId, projects.id))
      .where(and(eq(projects.userId, user.id), isNull(projects.deletedAt))).orderBy(projectStages.position, projectStages.id),
  ]);
  const projectChoices = projectRows.map(project => ({ ...project, stages: stageRows.filter(stage => stage.projectId === project.id).map(({ id, name }) => ({ id, name })) }));
  return (
    <CategoryProvider value={categories}><ProjectProvider value={projectChoices}><DraftProvider key={user.id}>
      <UndoProvider key={user.id}>
        <AppRefresh serverToday={today} />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:bg-accent focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-on-accent"
        >
          {m.AppLayout.skipToContent}</a>
        <div data-user-id={user.id} className="app-shell flex min-h-dvh flex-col pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-8">
          <TopNav />
          <ReminderRefresh />
          <div className="app-content mx-auto w-full max-w-[1180px] flex-1 px-4 pt-4 lg:px-5 lg:pt-6">
            <QuickAdd today={today} />
            <main id="main-content" className="app-main mt-2 lg:mt-4" tabIndex={-1}>
              <OrphanedDrafts />
              {children}
            </main>
          </div>
          <BottomNav />
        </div>
      </UndoProvider>
    </DraftProvider></ProjectProvider></CategoryProvider>
  );
}
