"use server";

import { editNotes } from "@/lib/notes";
import { parseNotesChange } from "@/lib/notes-input";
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
