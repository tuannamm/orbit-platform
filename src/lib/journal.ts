import { and, desc, eq, lt, sql } from "drizzle-orm";
import { accountWrite, db } from "../db/index.ts";
import { journalEntries as entries } from "../db/schema.ts";

export function photoKey(id: string) {
  return "journal/" + id;
}

export async function readJournal(userId: string, day: string, client: Pick<typeof db, "select"> = db) {
  const [row] = await client.select({ mood: entries.mood, favorite: entries.favorite, body: entries.body, revision: entries.revision, photos: entries.photos })
    .from(entries).where(and(eq(entries.userId, userId), eq(entries.day, day)));
  return row ?? { mood: null, favorite: false, body: "", revision: 0, photos: [] };
}

export function editJournal(userId: string, day: string, change:
  { body: string; revision: number } | { mood: number | null } | { favorite: boolean } | { add: string } | { remove: string }) {
  return accountWrite(userId, async tx => {
    const row = await readJournal(userId, day, tx);
    if ("body" in change) {
      if (change.revision !== row.revision) return change.body === row.body ? row : null;
      row.body = change.body;
      row.revision++;
    } else if ("mood" in change) {
      row.mood = change.mood;
    } else if ("favorite" in change) {
      row.favorite = change.favorite;
    } else if ("add" in change) {
      if (row.photos.length >= 10) return null;
      row.photos.push(change.add);
    } else {
      if (!row.photos.includes(change.remove)) return null;
      row.photos = row.photos.filter(id => id !== change.remove);
    }
    await tx.insert(entries).values({ userId, day, ...row })
      .onConflictDoUpdate({ target: [entries.userId, entries.day], set: { ...row, sample: false } });
    return row;
  });
}

export async function listJournal(userId: string, { query = "", favorites = false, before, month }: {
  query?: string; favorites?: boolean; before?: string; month?: string;
}) {
  const position = sql`strpos(lower(${entries.body}), lower(${query}))`;
  const rows = await db.select({
    day: entries.day, sample: entries.sample, mood: entries.mood, favorite: entries.favorite,
    photoCount: sql<number>`jsonb_array_length(${entries.photos})`,
    preview: sql<string>`substring(${entries.body} from greatest(1, ${position} - 35) for 180)`,
  }).from(entries).where(and(
    eq(entries.userId, userId),
    sql`(${entries.body} ~ '[^[:space:]]' or jsonb_array_length(${entries.photos}) > 0 or ${entries.mood} is not null or ${entries.favorite})`,
    month ? sql`${entries.day} >= ${month + '-01'}::date and ${entries.day} < ${month + '-01'}::date + interval '1 month'` : undefined,
    before ? lt(entries.day, before) : undefined,
    favorites ? eq(entries.favorite, true) : undefined,
    query ? sql`${position} > 0` : undefined,
  )).orderBy(desc(entries.day)).limit(32);
  return { rows: rows.slice(0, 31), more: rows.length > 31 };
}

export function clearJournalSamples(userId: string) {
  return accountWrite(userId, tx => tx.delete(entries)
    .where(and(eq(entries.userId, userId), eq(entries.sample, true)))
    .returning({ day: entries.day }));
}
