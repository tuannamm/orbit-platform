import { notFound } from "next/navigation";
import { ProjectDetailView } from "@/components/project-detail";
import { getProject } from "@/lib/projects";
import { requireUser } from "@/lib/session";
import { localDate, parseProjectId } from "@/lib/tasks";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  let projectId: string | null = null;
  try {
    projectId = parseProjectId(id);
  } catch {
    notFound();
  }
  if (!projectId) notFound();

  const today = localDate();
  const project = await getProject(user.id, projectId, today);
  if (!project) notFound();

  return <ProjectDetailView project={project} today={today} />;
}
