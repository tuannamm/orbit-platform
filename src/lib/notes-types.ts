import type { JSONContent } from "@tiptap/core";

export type NoteFolder = { id: string; name: string; parentId: string | null };
export type NoteTag = { id: string; name: string };
export type Note = {
  sample?: boolean; id: string; title: string; body: string; document?: JSONContent | null; folderId: string | null; tagIds: string[];
  revision: number; createdAt?: string; updatedAt: string;
};
export type NotesData = { total?: number; hasSamples?: boolean; notes: Note[]; folders: NoteFolder[]; tags: NoteTag[] };
export type NotesFilter = { kind: "all" | "inbox" } | { kind: "folder" | "tag"; id: string };
export type NotesChange =
  | { kind: "clearSamples"; id?: never }
  | { kind: "note"; id?: string; revision: number; title: string; body: string; document?: JSONContent | null; folderId: string | null; tagIds: string[] }
  | { kind: "reorderNote" | "reorderFolder"; id: string; target: string; after: boolean }
  | { kind: "moveNote"; id: string; revision: number; folderId: string | null }
  | { kind: "moveFolder"; id: string; parentId: string | null }
  | { kind: "deleteNote"; id: string; revision: number }
  | { kind: "folder"; id?: string; name: string; parentId: string | null }
  | { kind: "tag"; id?: string; name: string }
  | { kind: "deleteFolder" | "deleteTag"; id: string };
export type NotesError = "invalid" | "conflict" | "duplicate" | "notEmpty" | "cycle" | "failed";
export type NotesResult = { id: string; saved: Pick<Note, "id" | "revision" | "createdAt" | "updatedAt"> } | { id: string; data: NotesData } | { error: NotesError };
