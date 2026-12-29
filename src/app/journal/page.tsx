import { readJournal } from "@/lib/journal";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";
import { Journal } from "./journal";

export const metadata = { title: "Orbit Journal" };

export default async function JournalPage() {
  const user = await requireUser();
  const today = localDate();
  const entry = await readJournal(user.id, today);
  return <Journal key={user.id} userId={user.id} today={today} initial={entry} />;
}
