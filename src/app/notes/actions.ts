"use server";

import { redactFailure } from "@/db";
import { isValidIsoDate } from "@/lib/ui-dates";
import { editNotes, notePage, noteSuggestions, readNote, readNoteLinks, type NotePageRequest } from "@/lib/notes";
import { parseNotesChange, uuid } from "@/lib/notes-input";
import type { NotesChange, NotesResult } from "@/lib/notes-types";
import { getUser } from "@/lib/session";
import { formatLogError } from "@/lib/tasks";

export async function changeNotes(account: string, input: NotesChange): Promise<NotesResult> {
  const user = await getUser();
  if (!user || user.id !== account) return { error: "conflict" };
  const change = parseNotesChange(input);
  if (!change) return { error: "invalid" };
  try {
    return await editNotes(user.id, change);
  } catch (error) {
    console.error(formatLogError("notes.write", error));
    return { error: "failed" };
  }
}

export async function loadNote(account: string, id: string) {
  const user = await getUser();
  if (!user || user.id !== account || !uuid(id)) return null;
  return readNote(user.id, id).catch(redactFailure);
}

export async function loadLinks(account: string, id: string) {
  const user = await getUser();
  if (!user || user.id !== account || !uuid(id)) return null;
  return readNoteLinks(user.id, id).catch(redactFailure);
}

export async function suggestNotes(account: string, query: string, excludeId: string) {
  const user = await getUser();
  if (!user || user.id !== account || typeof query !== "string" || query.length > 200 || query.includes("\0")
    || (excludeId !== "" && !uuid(excludeId))) return null;
  return noteSuggestions(user.id, query, excludeId).catch(redactFailure);
}

export async function loadPage(account: string, request: NotePageRequest) {
  const user = await getUser();
  if (!user || user.id !== account || !request || typeof request !== "object" ||
      !Number.isSafeInteger(request.offset) || request.offset < 0) return null;
  if ("filter" in request) {
    const f = request.filter;
    if (!f || !["all","inbox","folder","tag"].includes(f.kind) ||
        ((f.kind === "folder" || f.kind === "tag") && !uuid(f.id))) return null;
  } else {
    const { query, filters: f } = request;
    if (typeof query !== "string" || query.length > 512 || query.includes("\0") || query.trim().split(/\s+/).length > 32 ||
        !f || typeof f !== "object" || (f.from && !isValidIsoDate(f.from)) || (f.to && !isValidIsoDate(f.to)) ||
        (f.folderId && f.folderId !== "inbox" && !uuid(f.folderId)) || (f.tagId && !uuid(f.tagId))) return null;
  }
  return notePage(user.id, request).catch(redactFailure);
}
