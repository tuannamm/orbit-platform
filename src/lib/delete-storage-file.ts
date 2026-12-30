import { generateText, type JSONContent } from "@tiptap/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import { accountWrite } from "../db/index.ts";
import { noteFiles, notes, taskFiles } from "../db/schema.ts";
import { editJournal, photoKey } from "./journal.ts";
import { noteFileKey } from "./note-files.ts";
import { noteExtensions, uuid } from "./notes-extensions.ts";
import { defaultStorage, objectKey } from "./storage.ts";
import type { OwnedFile } from "./storage-usage.ts";
import { parseRequiredDate } from "./tasks.ts";

function withoutFile(node: JSONContent, id: string): JSONContent {
  // A table cell, callout or document may require at least one block.
  if (node.attrs?.id === id && ["image", "attachment", "pdf"].includes(node.type ?? "")) return { type: "paragraph" };
  return node.content ? { ...node, content: node.content.map(child => withoutFile(child, id)) } : node;
}

async function detach(userId: string, { app, id, day }: OwnedFile) {
  if (app === "Journal") {
    if (typeof id !== "string" || !uuid(id.split(".")[0]) || !/^[a-f0-9-]+\.(jpg|webp)$/.test(id)) return null;
    return await editJournal(userId, parseRequiredDate(day), { remove: id }) ? photoKey(id) : null;
  }
  if (!uuid(id)) return null;
  return accountWrite(userId, async tx => {
    if (app === "Plan") {
      const [file] = await tx.delete(taskFiles).where(and(eq(taskFiles.userId, userId), eq(taskFiles.id, id),
        eq(taskFiles.status, "ready"), isNull(taskFiles.deletedAt))).returning({ task: taskFiles.taskId });
      return file ? objectKey(userId, file.task, id) : null;
    }
    if (app !== "Notes") return null;
    const [file] = await tx.delete(noteFiles).where(and(eq(noteFiles.userId, userId), eq(noteFiles.id, id))).returning();
    if (!file) return null;
    const affected = await tx.select({ id: notes.id, title: notes.title, document: notes.document }).from(notes)
      .where(and(eq(notes.userId, userId), sql`jsonb_path_exists(${notes.document},
        '$.** ? (@.attrs.id == $id && (@.type == "image" || @.type == "attachment" || @.type == "pdf"))',
        jsonb_build_object('id', ${id}::text))`)).for("update");
    for (const note of affected) {
      if (!note.document) continue;
      const document = withoutFile(note.document, id);
      const body = generateText(document, noteExtensions, { blockSeparator: "\n" });
      await tx.update(notes).set({ document, body, title: note.title || (body.trim() ? "" : file.name),
        revision: sql`${notes.revision} + 1`, updatedAt: new Date(), sample: false })
        .where(and(eq(notes.userId, userId), eq(notes.id, note.id)));
    }
    return noteFileKey(id);
  });
}

export async function deleteStorageFile(userId: string, file: OwnedFile) {
  if (!defaultStorage.isConfigured()) return "failed";
  const key = await detach(userId, file);
  if (!key) return "failed";
  // After commit the orphan sweep can retry a failed storage delete.
  try {
    await defaultStorage.deleteObject(key);
    return "deleted";
  } catch {
    return "cleanup";
  }
}
