import Launcher from "./launcher";
import { redirect } from "next/navigation";
import { getDay } from "@/lib/day";
import { dayTabContents } from "@/lib/day-tabs";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export const metadata = { title: "Orbit" };

export default async function OrbitHome({ searchParams }: PageProps<"/">) {
  // Keep existing reminders and bookmarked day views working.
  const params = await searchParams;
  const day = new URLSearchParams();
  for (const key of ["date", "tab", "quadrant"]) {
    const value = params[key];
    if (typeof value === "string") day.set(key, value);
  }
  if (day.size) redirect(`/plan?${day}`);

  const now = new Date();
  const today = localDate(now);
  const user = await requireUser();
  const data = await getDay(user.id, today, now);
  const { doneOfDay, all } = dayTabContents(data);
  return <Launcher stats={{ today, doneOfDay, all, minutes: data.totals.durationMinutes + data.totals.travelMinutes }} />;
}
