import { DelayDetails } from "@/components/delay-details";
import { OverviewView } from "@/components/overview-view";
import { redactFailure } from "@/db";
import { getCategories } from "@/lib/categories";
import { getOverview } from "@/lib/overview";
import { requireUser } from "@/lib/session";

export default async function OverviewPage({ searchParams }: PageProps<"/overview">) {
  const user = await requireUser();
  const params = await searchParams;
  const [data, categories] = await Promise.all([
    getOverview(user.id, new Date(), params.week),
    getCategories(user.id),
  ]).catch(redactFailure);
  if (params.view === "delays") return <DelayDetails week={data.week} today={data.today} />;
  return <OverviewView data={data} categories={categories} />;
}
