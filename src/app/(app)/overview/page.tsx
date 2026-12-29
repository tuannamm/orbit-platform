import { OverviewView } from "@/components/overview-view";
import { redactFailure } from "@/db";
import { getCategories } from "@/lib/categories";
import { getOverview } from "@/lib/overview";
import { requireUser } from "@/lib/session";

export default async function OverviewPage({ searchParams }: PageProps<"/overview">) {
  const user = await requireUser();
  const [data, categories] = await Promise.all([
    getOverview(user.id, new Date(), (await searchParams).week),
    getCategories(user.id),
  ]).catch(redactFailure);
  return <OverviewView data={data} categories={categories} />;
}
