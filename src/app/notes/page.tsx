import { NotesWorkspace } from "@/components/notes-workspace";
import { redactFailure } from "@/db";
import { readNotes } from "@/lib/notes";
import { requireUser } from "@/lib/session";
import { changeNotes } from "./actions";

export const metadata = { title: "Orbit Notes" };

export default async function NotesPage() {
  const user = await requireUser();
  const initial = await readNotes(user.id).catch(redactFailure);
  return (
    <main id="main-content" className="mx-auto min-h-dvh max-w-screen-2xl px-3 sm:px-5 [--accent:var(--cat-orange)]">
      <NotesWorkspace key={user.id} account={user.id} initial={initial} changeAction={changeNotes.bind(null, user.id)} />
    </main>
  );
}
