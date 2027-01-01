import { reorderNotes } from "./note-order.ts";
import { and, desc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { noteFolders as folders, noteTags as tags, noteTagLinks as links, notes } from "../db/schema.ts";
import { validateNoteFiles } from "./note-files.ts";
import { parseSearch, type SearchFilters } from "./notes-search.ts";
import type { Note, NotesFilter, NotesChange, NotesData, NotesError, NotesResult } from "./notes-types.ts";

const fields = {
  id: notes.id, title: notes.title, folderId: notes.folderId, revision: notes.revision,
  createdAt: notes.createdAt, updatedAt: notes.updatedAt, sample: notes.sample,
  // Drizzle drops column qualifiers in single-table selects. Keep the outer account explicit.
  tagIds: sql<string[]>`array(select l.tag_id from note_tag_links l where l.user_id = ${notes}.user_id and l.note_id = ${notes}.id order by l.tag_id)`,
};

function serialize(row: Omit<Note, "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date }) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

export async function readNote(userId: string, id: string) {
  const [row] = await db.select({ ...fields, body: notes.body, document: notes.document }).from(notes)
    .where(and(eq(notes.userId, userId), eq(notes.id, id), isNull(notes.deletedAt)));
  return row ? serialize(row) : null;
}

async function organize(client: Pick<Tx, "select">, userId: string) {
  return {
    folders: await client.select({ id: folders.id, parentId: folders.parentId, name: folders.name })
      .from(folders).where(eq(folders.userId, userId)).orderBy(folders.position, folders.name, folders.id),
    tags: await client.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.userId, userId)).orderBy(tags.name),
  };
}

export type NotePageRequest = { offset: number } & ({ filter: NotesFilter } | { query: string; filters: SearchFilters });

function fold(value: SQL) {
  return sql`replace(regexp_replace(lower(normalize(${value}, NFD)), ${"[\u0300-\u036f]"}, '', 'g'), ${"\u0111"}, 'd')`;
}

export async function noteSuggestions(userId: string, query: string, excludeId: string) {
  const title = fold(sql`${notes.title}`);
  const term = fold(sql`${query.trim()}::text`);
  const position = sql`strpos(${title}, ${term})`;
  const order = [desc(notes.updatedAt), sql`${notes.id}`];
  if (query.trim()) order.unshift(desc(sql`${title} = ${term}`), position);
  return db.select({ id: notes.id, title: notes.title }).from(notes)
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt), excludeId ? ne(notes.id, excludeId) : undefined,
      query.trim() ? sql`${position} > 0` : undefined))
    .orderBy(...order).limit(8);
}

export async function readNoteLinks(userId: string, id: string) {
  type Link = Pick<Note, "id" | "title">;
  const { rows } = await db.execute<{ incoming: Link[]; outgoing: Link[] }>(sql`
    select
      array(select json_build_object('id', n.id, 'title', n.title)
        from notes n
        where n.user_id = src.user_id and n.deleted_at is null and n.id <> src.id
          and jsonb_path_exists(n.document, '$.** ? (@.type == "wikiLink" && @.attrs.id == $id)',
            jsonb_build_object('id', src.id))
        order by n.updated_at desc, n.id) as incoming,
      array(select json_build_object('id', n.id, 'title', n.title)
        from (select distinct value as id from jsonb_array_elements_text(
          jsonb_path_query_array(src.document, '$.** ? (@.type == "wikiLink").attrs.id'))) refs
        join notes n on n.id::text = refs.id
        where n.user_id = src.user_id and n.deleted_at is null and n.id <> src.id
        order by n.updated_at desc, n.id) as outgoing
    from notes src
    where src.user_id = ${userId} and src.id = ${id} and src.deleted_at is null
  `);
  return rows.at(0) ?? null;
}

// New notes precede the manually ordered list until the next drag.
const noteOrder = [sql`${notes.position} asc nulls first`, desc(notes.createdAt), sql`${notes.id}`];

export async function notePage(userId: string, request: NotePageRequest, client: Pick<Tx, "select"> = db) {
  const where: SQL[] = [eq(notes.userId, userId), isNull(notes.deletedAt)];
  let preview = sql<string>`left(${notes.body}, 240)`;
  const order = [desc(notes.updatedAt), sql`${notes.id}`];
  let terms: string[] = [];
  if ("filter" in request) {
    order.splice(0, order.length, ...noteOrder);
    const filter = request.filter;
    if (filter.kind === "inbox") where.push(isNull(notes.folderId));
    if (filter.kind === "folder") where.push(eq(notes.folderId, filter.id));
    if (filter.kind === "tag") where.push(sql`${filter.id}::uuid = any(${fields.tagIds})`);
  } else {
    const { query, filters } = request;
    const meta = /#|in:/i.test(query) || filters.folderId ? await organize(client, userId) : { tags: [], folders: [] };
    const parsed = parseSearch({ ...meta, notes: [] }, query, filters);
    if (!parsed || parsed.favorite) return { notes: [], total: 0, terms };
    if (filters.folderId === "inbox") where.push(isNull(notes.folderId));
    else if (parsed.folderIds) where.push(inArray(notes.folderId, parsed.folderIds));
    for (const id of parsed.tags) where.push(sql`${id}::uuid = any(${fields.tagIds})`);
    const day = sql`(${filters.dateField === "createdAt" ? notes.createdAt : notes.updatedAt} at time zone 'Asia/Ho_Chi_Minh')::date`;
    if (filters.from) where.push(sql`${day} >= ${filters.from}::date`);
    if (filters.to) where.push(sql`${day} <= ${filters.to}::date`);
    if (parsed.image) where.push(sql`${notes.document} @? '$.**.type ? (@ == "image" || @ == "imageLink")'`);
    if (parsed.code) where.push(sql`case when ${notes.document} is null then ${notes.body} ~* ${"(?n)^[ \\t]*(```|\\w+ *:= *make\\(|(explain +analyze +)?select +.+ +from +\\S)"}
      else ${notes.document} @? '$.**.type ? (@ == "codeBlock" || @ == "code")' end`);
    terms = parsed.terms;
    if (terms.length) {
      const title = fold(sql`${notes.title}`);
      const body = sql`regexp_replace(${notes.body}, '[[:space:]]+', ' ', 'g')`;
      const normalized = fold(body);
      const matches = terms.map(term => sql`strpos(${title}, ${term}) > 0`);
      const positions = terms.map(term => sql`strpos(${normalized}, ${term})`);
      matches.forEach((match, i) => where.push(sql`(${match} or ${positions[i]} > 0)`));
      order.unshift(desc(sql`case when ${title} = ${parsed.phrase} then 4 when strpos(${title}, ${parsed.phrase}) > 0 then 3
        when ${and(...matches)} then 2 when ${sql.join(matches, sql.raw(" or "))} then 1 else 0 end`));
      const first = sql`least(${sql.join(positions.map(pos => sql`nullif(${pos}, 0)`), sql.raw(", "))})`;
      preview = sql<string>`substring(${body} from greatest(1, ${first} - 60) for 260)`;
    }
  }
  const rows = await client.select({ ...fields, body: preview, total: sql<number>`count(*) over()::int` })
    .from(notes).where(and(...where)).orderBy(...order).limit(30).offset(request.offset);
  return { total: rows[0]?.total ?? 0, notes: rows.map(serialize), terms };
}

export function readNotes(userId: string): Promise<NotesData> {
  return db.transaction(tx => snapshot(tx, userId), { isolationLevel: "repeatable read", accessMode: "read only" });
}

async function snapshot(tx: Tx, userId: string): Promise<NotesData> {
  const page = await notePage(userId, { offset: 0, filter: { kind: "all" } }, tx);
  const [sample] = await tx.select({ id: notes.id }).from(notes)
    .where(and(eq(notes.userId, userId), isNull(notes.deletedAt), eq(notes.sample, true))).limit(1);
  return { notes: page.notes, total: page.total, hasSamples: !!sample, ...await organize(tx, userId) };
}


const conflict = { error: "conflict" } as const;

async function applyChange(tx: Tx, userId: string, change: NotesChange): Promise<{ id: string } | Extract<NotesResult, { saved: unknown }> | { error: NotesError }> {
  const { id } = change;
  const ownNote = eq(notes.userId, userId);
  const ownFolder = eq(folders.userId, userId);
  const ownTag = eq(tags.userId, userId);
  if (change.kind === "reorderFolder") {
    const rows = await tx.select({ id: folders.id, parentId: folders.parentId }).from(folders)
      .where(ownFolder).orderBy(folders.position, folders.name, folders.id);
    const parent = rows.find(row => row.id === change.id)?.parentId;
    const ordered = reorderNotes(rows.filter(row => row.parentId === parent), change.id, change.target, change.after);
    if (!ordered) return conflict;
    await tx.execute(sql`update note_folders f set position = r.pos::int
      from unnest(${sql.param(ordered.map(row => row.id))}::uuid[]) with ordinality as r(id, pos)
      where f.user_id = ${userId} and f.id = r.id and f.position is distinct from r.pos`);
    return { id: change.id };
  }
  if (change.kind === "reorderNote") {
    const rows = await tx.select({ id: notes.id }).from(notes)
      .where(and(ownNote, isNull(notes.deletedAt))).orderBy(...noteOrder);
    const ordered = reorderNotes(rows, change.id, change.target, change.after);
    if (!ordered) return conflict;
    await tx.execute(sql`update notes n set position = r.pos::int
      from unnest(${sql.param(ordered.map(row => row.id))}::uuid[]) with ordinality as r(id, pos)
      where n.user_id = ${userId} and n.id = r.id and n.position is distinct from r.pos`);
    return { id: change.id };
  }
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
  if (change.kind === "moveNote" || change.kind === "note" || change.kind === "deleteNote") {
    const current = and(ownNote, eq(notes.revision, change.revision), isNull(notes.deletedAt));
    if (change.kind === "deleteNote") {
      const [removed] = await tx.update(notes).set({ deletedAt: new Date() })
        .where(and(current, eq(notes.id, change.id))).returning({ id: notes.id });
      return removed ?? conflict;
    }
    const { folderId } = change;
    if (folderId) {
      const [folder] = await tx.select({ id: folders.id }).from(folders).where(and(ownFolder, eq(folders.id, folderId)));
      if (!folder) return { error: "invalid" };
    }
    if (change.kind === "moveNote") {
      const [moved] = await tx.update(notes).set({ folderId, revision: change.revision + 1, sample: false })
        .where(and(current, eq(notes.id, change.id))).returning({ id: notes.id });
      return moved ?? conflict;
    }
    const { title, body, tagIds } = change;
    if (tagIds.length) {
      const valid = await tx.select({ id: tags.id }).from(tags).where(and(ownTag, inArray(tags.id, tagIds)));
      if (valid.length !== tagIds.length) return { error: "invalid" };
    }
    if (!await validateNoteFiles(tx, userId, change.document)) return { error: "invalid" };
    const fields = { title, body, folderId, document: change.document ?? null, sample: false };
    const metadata = { id: notes.id, revision: notes.revision, updatedAt: notes.updatedAt, createdAt: notes.createdAt };
    const [saved] = id
      ? await tx.update(notes).set({ ...fields, updatedAt: new Date(), revision: change.revision + 1 })
          .where(and(current, eq(notes.id, id))).returning(metadata)
      : await tx.insert(notes).values({ userId, ...fields }).returning(metadata);
    if (!saved) return conflict;
    if (id) await tx.delete(links).where(and(eq(links.userId, userId), eq(links.noteId, id)));
    if (tagIds.length) await tx.insert(links).values(tagIds.map(tagId => ({ userId, noteId: saved.id, tagId })));
    return { id: saved.id, saved: { ...saved, createdAt: saved.createdAt.toISOString(), updatedAt: saved.updatedAt.toISOString() } };
  }
  if (change.kind === "folder" || change.kind === "moveFolder") {
    const { parentId } = change;
    if (parentId) {
      const tree = await tx.select({ id: folders.id, parent: folders.parentId }).from(folders).where(ownFolder);
      const parents = new Map(tree.map(row => [row.id, row.parent]));
      if (!parents.has(parentId)) return { error: "invalid" };
      for (let parent: string | null = parentId; parent; parent = parents.get(parent) ?? null) {
        if (parent === id?.toLowerCase()) return { error: "cycle" };
      }
    }
    if (change.kind === "moveFolder") {
      const [moved] = await tx.update(folders).set({ parentId, position: null, sample: false })
        .where(and(ownFolder, eq(folders.id, change.id))).returning({ id: folders.id });
      return moved ?? conflict;
    }
    const { name } = change;
    const [folder] = id
      ? await tx.update(folders).set({ name, parentId, position: sql`case when ${folders.parentId} is not distinct from ${parentId}::uuid then ${folders.position} end`, sample: false }).where(and(ownFolder, eq(folders.id, id))).returning({ id: folders.id })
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
      if ("error" in result || "saved" in result) return result;
      return { id: result.id, data: await snapshot(tx, userId) };
    });
  } catch (error) {
    if (error instanceof Error && (error.cause as { code?: string })?.code === "23505") return { error: "duplicate" };
    throw error;
  }
}
