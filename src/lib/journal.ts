import { and, eq } from "drizzle-orm";
import { accountWrite, db } from "../db/index.ts";
import { journalEntries as entries } from "../db/schema.ts";

export function photoKey(id: string) {
  return "journal/" + id;
}

export async function readJournal(userId: string, day: string, client: Pick<typeof db, "select"> = db) {
  const [row] = await client.select({ body: entries.body, revision: entries.revision, photos: entries.photos })
    .from(entries).where(and(eq(entries.userId, userId), eq(entries.day, day)));
  return row ?? { body: "", revision: 0, photos: [] };
}

export function editJournal(userId: string, day: string, change:
  { body: string; revision: number } | { add: string } | { remove: string }) {
  return accountWrite(userId, async tx => {
    const row = await readJournal(userId, day, tx);
    if ("body" in change) {
      if (change.revision !== row.revision) return change.body === row.body ? row : null;
      row.body = change.body;
      row.revision++;
    } else if ("add" in change) {
      if (row.photos.length >= 10) return null;
      row.photos.push(change.add);
    } else {
      if (!row.photos.includes(change.remove)) return null;
      row.photos = row.photos.filter(id => id !== change.remove);
    }
    await tx.insert(entries).values({ userId, day, ...row })
      .onConflictDoUpdate({ target: [entries.userId, entries.day], set: row });
    return row;
  });
}
