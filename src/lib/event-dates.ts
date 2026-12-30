import { and, between, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import { eventCancellations, eventCompletions, type EventRow } from "../db/schema.ts";

async function datesByEvent(
  eventRows: EventRow[],
  rangeStart: string,
  rangeEnd: string,
  table: typeof eventCancellations | typeof eventCompletions,
): Promise<Map<string, Set<string>>> {
  const ids = eventRows.filter(row => table === eventCompletions || row.repeatsWeekly).map((row) => row.id);
  const map = new Map<string, Set<string>>();
  if (ids.length === 0) return map;
  const rows = await db
    .select()
    .from(table)
    .where(
      and(
        inArray(table.eventId, ids),
        between(table.date, rangeStart, rangeEnd),
      ),
    );
  for (const row of rows) {
    let set = map.get(row.eventId);
    if (!set) {
      set = new Set<string>();
      map.set(row.eventId, set);
    }
    set.add(row.date);
  }
  return map;
}

export function getEventDates(rows: EventRow[], from: string, to: string) {
  return Promise.all([
    datesByEvent(rows, from, to, eventCancellations),
    datesByEvent(rows, from, to, eventCompletions),
  ]);
}
