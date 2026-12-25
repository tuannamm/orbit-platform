import { OverviewView } from "@/components/overview-view";
import { redactFailure } from "@/db";
import { getCategories } from "@/lib/categories";
import { getOverview } from "@/lib/overview";
import { requireUser } from "@/lib/session";

export default async function OverviewPage() {
  const user = await requireUser();
  const [data, categories] = await Promise.all([
    getOverview(user.id),
    getCategories(user.id),
  ]).catch(redactFailure);
  return <OverviewView data={data} categories={categories} />;
}
