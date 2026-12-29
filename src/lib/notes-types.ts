export type NoteFolder = { id: string; name: string; parentId: string | null };
export type NoteTag = { id: string; name: string };
export type Note = {
  id: string; title: string; body: string; folderId: string | null; tagIds: string[];
  revision: number; updatedAt: string;
};
export type NotesData = { notes: Note[]; folders: NoteFolder[]; tags: NoteTag[] };
export type NotesFilter = { kind: "all" | "inbox" } | { kind: "folder" | "tag"; id: string };
export type NotesChange =
  | { kind: "note"; id?: string; revision: number; title: string; body: string; folderId: string | null; tagIds: string[] }
  | { kind: "deleteNote"; id: string; revision: number }
  | { kind: "folder"; id?: string; name: string; parentId: string | null }
  | { kind: "tag"; id?: string; name: string }
  | { kind: "deleteFolder" | "deleteTag"; id: string };
export type NotesError = "invalid" | "conflict" | "duplicate" | "notEmpty" | "cycle" | "failed";
export type NotesResult = { id: string; data: NotesData } | { error: NotesError };
