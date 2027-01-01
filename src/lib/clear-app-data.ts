import { eq } from "drizzle-orm";
import { accountWrite } from "../db/index.ts";
import { habits, habitSamples, lingoEntries, lingoWords, journalEntries, notes, noteFiles, noteFolders, noteTags } from "../db/schema.ts";
import { clearHabitData } from "./habit-data.ts";
import { clearJournalSamples, photoKey } from "./journal.ts";
import { editNotes } from "./notes.ts";
import { noteFileKey } from "./note-files.ts";
import { deleteObjectsBestEffort } from "./files.ts";
import type { StorageClient } from "./storage.ts";

export type DataApp = "Habits" | "Journal" | "Notes" | "Lingo";

export async function clearAppData(userId: string, app: DataApp, mode: "sample" | "all", storage?: StorageClient) {
  if (mode !== "sample" && mode !== "all") throw Error("Invalid mode");
  if (app === "Lingo") {
    if (mode === "all") await accountWrite(userId, async tx => {
      await tx.delete(lingoEntries).where(eq(lingoEntries.userId, userId));
      await tx.delete(lingoWords).where(eq(lingoWords.userId, userId));
    });
    return { timers: [], remaining: 0 };
  }
  if (app === "Habits") {
    const timers = await accountWrite(userId, async tx => {
      const ids = mode === "all"
        ? (await tx.select({ id: habits.id }).from(habits).where(eq(habits.userId, userId))).map(row => row.id)
        : (await tx.select().from(habitSamples).where(eq(habitSamples.userId, userId)))[0]?.habitIds ?? [];
      await clearHabitData(tx, userId, mode);
      return ids;
    });
    return { timers, remaining: 0 };
  }
  if (app !== "Journal" && app !== "Notes") throw Error("Invalid app");
  if (mode === "sample") {
    if (app === "Journal") await clearJournalSamples(userId);
    else if ("error" in await editNotes(userId, { kind: "clearSamples" })) throw Error("Sample cleanup failed");
    return { timers: [], remaining: 0 };
  }
  const keys = await accountWrite(userId, async tx => {
    if (app === "Journal") {
      const rows = await tx.delete(journalEntries).where(eq(journalEntries.userId, userId)).returning({ photos: journalEntries.photos });
      return rows.flatMap(row => row.photos.map(photoKey));
    }
    await tx.delete(notes).where(eq(notes.userId, userId));
    await tx.delete(noteFolders).where(eq(noteFolders.userId, userId));
    await tx.delete(noteTags).where(eq(noteTags.userId, userId));
    const files = await tx.delete(noteFiles).where(eq(noteFiles.userId, userId)).returning({ id: noteFiles.id });
    return files.map(file => noteFileKey(file.id));
  });
  const { remaining } = await deleteObjectsBestEffort(keys, { storage });
  return { timers: [], remaining };
}
