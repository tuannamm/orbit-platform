import { redirect } from "next/navigation";

export default async function Page({ searchParams }: PageProps<"/settings">) {
  const { tab } = await searchParams;
  if (tab === "account") redirect("/preferences");
  if (tab === "categories" || tab === "data") redirect(`/preferences#${tab}`);
  redirect("/preferences#reminders");
}
