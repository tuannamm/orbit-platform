import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { noteFolders as folders, noteTags as tags, noteTagLinks as links, notes } from "../db/schema.ts";
import type { NotesChange, NotesData, NotesError, NotesResult } from "./notes-types.ts";

export function readNotes(userId: string): Promise<NotesData> {
  return db.transaction(tx => snapshot(tx, userId), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function snapshot(tx: Tx, userId: string): Promise<NotesData> {
  const { id, title, body, folderId, revision, createdAt, updatedAt } = notes;
  const rows = await tx.select({
    id, title, body, folderId, revision, createdAt, updatedAt, document: notes.document, sample: notes.sample,
    tagIds: sql<string[]>`coalesce(array_agg(${links.tagId} order by ${links.tagId}) filter (where ${links.tagId} is not null), '{}')`,
  }).from(notes)
    .leftJoin(links, and(eq(links.userId, notes.userId), eq(links.noteId, id)))
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt)))
    .groupBy(notes.userId, id).orderBy(desc(updatedAt), id);
  return {
    hasSamples: rows.some(row => row.sample),
    notes: rows.map(row => ({ ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() })),
    folders: await tx.select({ id: folders.id, parentId: folders.parentId, name: folders.name })
      .from(folders).where(eq(folders.userId, userId)).orderBy(folders.name),
    tags: await tx.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.userId, userId)).orderBy(tags.name),
  };
}

const conflict = { error: "conflict" } as const;

async function applyChange(tx: Tx, userId: string, change: NotesChange): Promise<{ id: string } | { error: NotesError }> {
  const { id } = change;
  const ownNote = eq(notes.userId, userId);
  const ownFolder = eq(folders.userId, userId);
  const ownTag = eq(tags.userId, userId);
  if (change.kind === "clearSamples") {
    await tx.delete(notes).where(and(ownNote, eq(notes.sample, true)));
    await tx.delete(tags).where(and(ownTag, eq(tags.sample, true),
      sql`not exists (select 1 from note_tag_links l where l.user_id = ${tags.userId} and l.tag_id = ${tags.id})`));
    // Remove empty leaves first so folders containing personal notes or subfolders survive.
    while (true) {
      const removed = await tx.delete(folders).where(and(ownFolder, eq(folders.sample, true),
        sql`not exists (select 1 from notes n where n.user_id = ${folders.userId} and n.folder_id = ${folders.id})`,
        sql`not exists (select 1 from note_folders f where f.user_id = ${folders.userId} and f.parent_id = ${folders.id})`));
      if (!removed.rowCount) break;
    }
    return { id: "" };
  }
  if (change.kind === "note" || change.kind === "deleteNote") {
    const current = and(ownNote, eq(notes.revision, change.revision), isNull(notes.deletedAt));
    if (change.kind === "deleteNote") {
      const [removed] = await tx.update(notes).set({ deletedAt: new Date() })
        .where(and(current, eq(notes.id, change.id))).returning({ id: notes.id });
      return removed ?? conflict;
    }
    const { title, body, folderId, tagIds } = change;
    if (folderId) {
      const [folder] = await tx.select({ id: folders.id }).from(folders).where(and(ownFolder, eq(folders.id, folderId)));
      if (!folder) return { error: "invalid" };
    }
    if (tagIds.length) {
      const valid = await tx.select({ id: tags.id }).from(tags).where(and(ownTag, inArray(tags.id, tagIds)));
      if (valid.length !== tagIds.length) return { error: "invalid" };
    }
    const fields = { title, body, folderId, document: change.document ?? null, sample: false };
    const [saved] = id
      ? await tx.update(notes).set({ ...fields, updatedAt: new Date(), revision: change.revision + 1 })
          .where(and(current, eq(notes.id, id))).returning({ id: notes.id })
      : await tx.insert(notes).values({ userId, ...fields }).returning({ id: notes.id });
    if (!saved) return conflict;
    if (id) await tx.delete(links).where(and(eq(links.userId, userId), eq(links.noteId, id)));
    if (tagIds.length) await tx.insert(links).values(tagIds.map(tagId => ({ userId, noteId: saved.id, tagId })));
    return saved;
  }
  if (change.kind === "folder") {
    const { name, parentId } = change;
    if (parentId) {
      const tree = await tx.select({ id: folders.id, parent: folders.parentId }).from(folders).where(ownFolder);
      const parents = new Map(tree.map(row => [row.id, row.parent]));
      if (!parents.has(parentId)) return { error: "invalid" };
      for (let parent: string | null = parentId; parent; parent = parents.get(parent) ?? null) {
        if (parent === id?.toLowerCase()) return { error: "cycle" };
      }
    }
    const [folder] = id
      ? await tx.update(folders).set({ name, parentId, sample: false }).where(and(ownFolder, eq(folders.id, id))).returning({ id: folders.id })
      : await tx.insert(folders).values({ userId, name, parentId }).returning({ id: folders.id });
    return folder ?? conflict;
  }
  if (change.kind === "deleteFolder") {
    const contents = and(ownNote, eq(notes.folderId, change.id));
    const [child] = await tx.select({ id: folders.id }).from(folders).where(and(ownFolder, eq(folders.parentId, change.id))).limit(1);
    const [note] = await tx.select({ id: notes.id }).from(notes).where(and(contents, isNull(notes.deletedAt))).limit(1);
    if (child || note) return { error: "notEmpty" };
    // Trashed notes return to Inbox if their folder no longer exists.
    await tx.update(notes).set({ folderId: null }).where(contents);
    const [removed] = await tx.delete(folders).where(and(ownFolder, eq(folders.id, change.id))).returning({ id: folders.id });
    return removed ?? conflict;
  }
  if (change.kind === "deleteTag") {
    const affected = tx.select({ id: links.noteId }).from(links).where(and(eq(links.userId, userId), eq(links.tagId, change.id)));
    await tx.update(notes).set({ revision: sql`${notes.revision} + 1` }).where(and(ownNote, inArray(notes.id, affected)));
    const [removed] = await tx.delete(tags).where(and(ownTag, eq(tags.id, change.id))).returning({ id: tags.id });
    return removed ?? conflict;
  }
  if (change.kind === "tag") {
    const { name } = change;
    const [tag] = id
      ? await tx.update(tags).set({ name, sample: false }).where(and(ownTag, eq(tags.id, id))).returning({ id: tags.id })
      : await tx.insert(tags).values({ userId, name }).returning({ id: tags.id });
    return tag ?? conflict;
  }
  return { error: "invalid" };
}

export async function editNotes(userId: string, change: NotesChange): Promise<NotesResult> {
  try {
    return await accountWrite(userId, async tx => {
      const result = await applyChange(tx, userId, change);
      return "error" in result ? result : { id: result.id, data: await snapshot(tx, userId) };
    });
  } catch (error) {
    if (error instanceof Error && (error.cause as { code?: string })?.code === "23505") return { error: "duplicate" };
    throw error;
  }
}
