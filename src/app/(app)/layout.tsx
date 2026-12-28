import { PlanShell } from "@/components/plan-shell";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { projects, projectStages } from "@/db/schema";
import { ProjectProvider } from "@/components/project-store";
import { getMessages } from "@/lib/i18n/server";
import { CategoryProvider } from "@/components/category-store";
import { getCategories } from "@/lib/categories";
import { AppRefresh } from "@/components/app-refresh";
import { DraftProvider } from "@/components/draft-store";
import { UndoProvider } from "@/components/undo-toast";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export const metadata = { title: "Orbit Plan" };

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
        <PlanShell userId={user.id} today={today}>{children}</PlanShell>
      </UndoProvider>
    </DraftProvider></ProjectProvider></CategoryProvider>
  );
}
