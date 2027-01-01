import { LingoWorkspace } from "@/components/lingo-workspace";
import { AppRefresh } from "@/components/app-refresh";
import { UndoProvider } from "@/components/undo-toast";
import { getWords, getEntries } from "@/lib/lingo-data";
import { requireUser } from "@/lib/session";
import { localDate } from "@/lib/tasks";

export const metadata = { title: "Orbit Lingo" };

export default async function LingoPage() {
  const user = await requireUser();
  const today = localDate();
  const [words, entries] = await Promise.all([getWords(user.id), getEntries(user.id)]);
  return <UndoProvider key={user.id}><AppRefresh serverToday={today} /><LingoWorkspace key={today} account={user.id} initialEntries={entries} initial={words} today={today} /></UndoProvider>;
}
