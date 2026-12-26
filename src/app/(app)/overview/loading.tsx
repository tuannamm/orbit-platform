import { getMessages } from "@/lib/i18n/server";
export default async function OverviewLoading() {
  const m = await getMessages();
  return <div className="mx-auto max-w-5xl space-y-5">
    <h1 className="text-2xl font-bold tracking-tight">{m.AppOverviewLoading.title}</h1>
    <p role="status" className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">{m.AppOverviewLoading.loading}</p>
  </div>;
}
