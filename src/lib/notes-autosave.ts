import type { Note, NotesChange, NotesError, NotesResult } from "./notes-types.ts";

export async function drainNote(
  draft: { current: Note | null },
  write: (change: NotesChange) => Promise<NotesResult>,
  committed: (saved: Note) => void,
): Promise<NotesError | null> {
  while (draft.current) {
    const sent: Note = draft.current;
    const { id, revision, title, body, document, folderId, tagIds } = sent;
    if (!title.trim() && !body.trim()) return "invalid";
    // Server Actions require plain objects. ProseMirror attributes have a null prototype.
    const result = await write({ kind: "note", id: id || undefined, revision, title, body, document: structuredClone(document), folderId, tagIds });
    if ("error" in result) return result.error;
    const saved = "saved" in result && result.saved;
    if (!saved) return "conflict";
    // A changed draft during the first insert must continue as an update.
    draft.current = draft.current === sent ? null : { ...draft.current, id: saved.id, revision: saved.revision };
    committed({ ...sent, ...saved, sample: false });
  }
  return null;
}
