import { ProjectList } from "@/components/project-list";
import { getProjects, quietProjects } from "@/lib/projects";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export default async function ProjectsPage() {
  const user = await requireUser();
  const today = localDate();
  const [projectRows, quietRows] = await Promise.all([
    getProjects(user.id, today),
    quietProjects(user.id, today),
  ]);

  return (
    <div className="mx-auto max-w-2xl">
      <ProjectList projects={projectRows} quietIds={quietRows.map((row) => row.id)} today={today} />
    </div>
  );
}
