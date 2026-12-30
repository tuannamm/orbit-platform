import { NotesWorkspace } from "@/components/notes-workspace";
import { redactFailure } from "@/db";
import { uuid } from "@/lib/notes-input";
import { readNote, readNotes } from "@/lib/notes";
import { requireUser } from "@/lib/session";
import { changeNotes } from "./actions";

export const metadata = { title: "Orbit Notes" };

export default async function NotesPage({ searchParams }: PageProps<"/notes">) {
  const user = await requireUser();
  const { note } = await searchParams;
  const [initial, selected] = await Promise.all([
    readNotes(user.id), uuid(note) ? readNote(user.id, note) : null,
  ]).catch(redactFailure);
  return (
    <main id="main-content" className="mx-auto min-h-dvh max-w-screen-2xl px-3 sm:px-5 [--accent:var(--cat-orange)]">
      <NotesWorkspace key={user.id + ":" + (selected?.id ?? "")} selected={selected} account={user.id} initial={initial} changeAction={changeNotes.bind(null, user.id)} />
    </main>
  );
}
