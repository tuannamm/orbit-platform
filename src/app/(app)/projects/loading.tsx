import { getMessages } from "@/lib/i18n/server";

export default async function ProjectsLoading() {
  const m = await getMessages();
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-bold tracking-tight">{m.AppProjectsLoading.title}</h1>
      <p role="status" className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">
        {m.AppProjectsLoading.loading}
      </p>
    </div>
  );
}
