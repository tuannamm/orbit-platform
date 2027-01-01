import { parseDocument } from "./notes-input.ts";
import { ENTRY_LIMITS, KINDS, type EntryInput, type EntrySummary, type Entry } from "./lingo.ts";
import { and, count, desc, eq, inArray, lte } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { lingoEntries, lingoEntryWords, lingoWords } from "../db/schema.ts";
import { BULK_LIMIT, LIMITS, SKILLS, imageAddress, findDuplicate, parseBulk, rated, type Exam, type Word, type WordFields } from "./lingo.ts";
import { formatLogError, localDate, parseRequiredDate, parseTaskId, ValidationError } from "./tasks.ts";

type Failure = { ok: false; error: "missing" | "invalid" | "limit" | "failed" };
type Saved = { ok: true; word: Word } | Failure | { ok: false; error: "duplicate"; word: Word };
type Rating = { ok: true; word: Word } | Failure | { ok: false; error: "stale"; word: Word };

function word(row: typeof lingoWords.$inferSelect): Word {
  return { id: row.id, exam: row.exam, term: row.term, reading: row.reading, meaning: row.meaning,
    partOfSpeech: row.partOfSpeech, topic: row.topic, level: row.level, skills: row.skills,
    collocations: row.collocations, synonyms: row.synonyms, wordFamily: row.wordFamily,
    measureWord: row.measureWord, example: row.example, exampleReading: row.exampleReading,
    exampleTranslation: row.exampleTranslation, imageUrl: row.imageUrl, box: row.box, dueOn: row.dueOn };
}

export async function getWords(userId: string): Promise<Word[]> {
  // shortcut: load up to 5000 words for local search; use server pagination if the account limit grows.
  return (await db.select().from(lingoWords).where(eq(lingoWords.userId, userId))
    .orderBy(desc(lingoWords.createdAt), desc(lingoWords.id))).map(word);
}

export async function countDue(userId: string, today: string): Promise<number> {
  const [row] = await db.select({ value: count() }).from(lingoWords)
    .where(and(eq(lingoWords.userId, userId), lte(lingoWords.dueOn, today)));
  return row.value;
}

function invalid(): never { throw new ValidationError("formInvalid"); }
function examOf(value: unknown): Exam {
  return value === "ielts" || value === "hsk" ? value : invalid();
}
function fields(input: WordFields): WordFields {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid();
  const exam = examOf(input.exam);
  const text = (key: Exclude<keyof WordFields, "exam" | "skills" | "level" | "imageUrl">) => {
    const value = input[key];
    if (typeof value !== "string" || value.includes("\0")) invalid();
    const clean = value.trim().normalize("NFC");
    const limit = key in LIMITS ? LIMITS[key as keyof typeof LIMITS] : LIMITS.long;
    if ([...clean].length > limit) invalid();
    return clean;
  };
  if (!Array.isArray(input.skills) || input.skills.some(skill => !SKILLS.includes(skill))) invalid();
  if (input.level !== null && (!Number.isInteger(input.level) || input.level < 1 || input.level > 7)) invalid();
  if (typeof input.imageUrl !== "string" || input.imageUrl.includes("\0")) invalid();
  const imageUrl = input.imageUrl.trim() ? imageAddress(input.imageUrl) : "";
  if (imageUrl === null) invalid();
  const value = { imageUrl, exam, term: text("term"), reading: text("reading"), meaning: text("meaning"), partOfSpeech: text("partOfSpeech"),
    topic: text("topic"), level: input.level, skills: [...new Set(input.skills)], collocations: text("collocations"),
    synonyms: text("synonyms"), wordFamily: text("wordFamily"), measureWord: text("measureWord"), example: text("example"),
    exampleReading: text("exampleReading"), exampleTranslation: text("exampleTranslation") };
  if (!value.term || !value.meaning) invalid();
  if (exam === "ielts") Object.assign(value, { level: null, measureWord: "", exampleReading: "" });
  else Object.assign(value, { topic: "", skills: [], collocations: "", synonyms: "", wordFamily: "" });
  return value;
}

const owned = (userId: string, id: string) => and(eq(lingoWords.userId, userId), eq(lingoWords.id, id));
const rows = async (tx: Tx, userId: string) => (await tx.select().from(lingoWords).where(eq(lingoWords.userId, userId))).map(word);

export function createLingoActions(deps: { getUser: () => Promise<{ id: string } | null | undefined>; revalidate: () => void }) {
  async function run<T extends { ok: boolean }>(write: (tx: Tx, userId: string) => Promise<T>, revalidate = true): Promise<T | Failure> {
    try {
      const user = await deps.getUser();
      if (!user) return { ok: false, error: "missing" };
      const result = await accountWrite(user.id, tx => write(tx, user.id));
      if (result.ok && revalidate) deps.revalidate();
      return result;
    } catch (error) {
      if (error instanceof ValidationError) return { ok: false, error: "invalid" };
      console.error(formatLogError("lingo", error));
      return { ok: false, error: "failed" };
    }
  }
  return {

    loadEntry(id: string): Promise<{ ok: true; entry: Entry } | Failure> {
      return run(async (tx, userId) => {
        parseTaskId(id);
        const [row] = await tx.select().from(lingoEntries).where(entryOwned(userId, id));
        if (!row) return { ok: false, error: "missing" } as Failure;
        return { ok: true, entry: { ...await entrySummary(tx, row), body: row.body, document: row.document } } as const;
      }, false);
    },
    saveEntry(input: EntryInput): Promise<{ ok: true; entry: EntrySummary } | Failure | { ok: false; error: "conflict" }> {
      return run(async (tx, userId) => {
        if (!input || typeof input !== "object") invalid();
        const exam = examOf(input.exam);
        if (!KINDS.includes(input.kind) || (exam === "hsk" && input.kind === "idea")) invalid();
        const title = entryText(input.title, ENTRY_LIMITS.title).trim();
        const topic = entryText(input.topic, ENTRY_LIMITS.topic).trim();
        const body = entryText(input.body, ENTRY_LIMITS.body);
        if (!title || !Number.isSafeInteger(input.revision) || (input.id ? input.revision < 1 : input.revision !== 0)) invalid();
        if (input.level !== null && (!Number.isInteger(input.level) || input.level < 1 || input.level > 7)) invalid();
        if (!Array.isArray(input.wordIds) || input.wordIds.length > ENTRY_LIMITS.words || new Set(input.wordIds).size !== input.wordIds.length) invalid();
        const wordIds = input.wordIds.map(parseTaskId);
        const document = parseDocument(input.document, ["image", "pdf", "attachment", "wikiLink"]);
        if (!document) invalid();
        if (wordIds.length) {
          const linked = await tx.select({ id: lingoWords.id }).from(lingoWords).where(and(eq(lingoWords.userId, userId), eq(lingoWords.exam, exam), inArray(lingoWords.id, wordIds)));
          if (linked.length !== wordIds.length) invalid();
        }
        const id = input.id === undefined ? undefined : parseTaskId(input.id);
        if (id) {
          const [current] = await tx.select({ revision: lingoEntries.revision }).from(lingoEntries).where(entryOwned(userId, id));
          if (!current) return { ok: false, error: "missing" } as Failure;
          if (current.revision !== input.revision) return { ok: false, error: "conflict" } as const;
        } else {
          const [total] = await tx.select({ value: count() }).from(lingoEntries).where(eq(lingoEntries.userId, userId));
          if (total.value >= ENTRY_LIMITS.entries) return { ok: false, error: "limit" } as Failure;
        }
        const values = { exam, kind: input.kind, title, body, document, topic: exam === "ielts" ? topic : "", level: exam === "hsk" ? input.level : null, revision: input.revision + 1, updatedAt: new Date() };
        const [row] = id ? await tx.update(lingoEntries).set(values).where(entryOwned(userId, id)).returning()
          : await tx.insert(lingoEntries).values({ ...values, userId }).returning();
        await tx.delete(lingoEntryWords).where(and(eq(lingoEntryWords.userId, userId), eq(lingoEntryWords.entryId, row.id)));
        if (wordIds.length) await tx.insert(lingoEntryWords).values(wordIds.map(wordId => ({ userId, entryId: row.id, wordId })));
        return { ok: true, entry: await entrySummary(tx, row) } as const;
      });
    },
    deleteEntry(id: string): Promise<{ ok: true } | Failure> {
      return run(async (tx, userId) => {
        parseTaskId(id);
        const rows = await tx.delete(lingoEntries).where(entryOwned(userId, id)).returning({ id: lingoEntries.id });
        return rows.length ? { ok: true } as const : { ok: false, error: "missing" } as Failure;
      });
    },
    saveWord(input: WordFields & { id?: string }): Promise<Saved> {
      return run<Saved>(async (tx, userId) => {
        const value = fields(input);
        const id = input.id === undefined ? undefined : parseTaskId(input.id);
        const words = await rows(tx, userId);
        if (id && !words.some(item => item.id === id)) return { ok: false, error: "missing" };
        const duplicate = findDuplicate(words, { ...value, id });
        if (duplicate) return { ok: false, error: "duplicate", word: duplicate };
        if (!id && words.length >= 5000) return { ok: false, error: "limit" };
        const [saved] = id
          ? await tx.update(lingoWords).set({ ...value, updatedAt: new Date() }).where(owned(userId, id)).returning()
          : await tx.insert(lingoWords).values({ ...value, userId, dueOn: localDate() }).returning();
        return { ok: true, word: word(saved) };
      });
    },
    saveWords(exam: Exam, text: string): Promise<{ ok: true; words: Word[] } | Failure> {
      return run(async (tx, userId) => {
        examOf(exam);
        if (typeof text !== "string" || text.includes("\0")) invalid();
        const words = await rows(tx, userId);
        const lines = parseBulk(text, exam, words);
        if (lines.length > BULK_LIMIT) invalid();
        const fresh = lines.filter(line => line.state === "new");
        if (words.length + fresh.length > 5000) return { ok: false, error: "limit" } as Failure;
        if (!fresh.length) return { ok: true, words: [] } as const;
        const saved = await tx.insert(lingoWords).values(fresh.map(line => ({ userId, exam, term: line.term,
          reading: line.reading, meaning: line.meaning, dueOn: localDate() }))).returning();
        return { ok: true, words: saved.map(word) } as const;
      });
    },
    deleteWord(id: string): Promise<{ ok: true } | Failure> {
      return run(async (tx, userId) => {
        parseTaskId(id);
        const deleted = await tx.delete(lingoWords).where(owned(userId, id)).returning({ id: lingoWords.id });
        return deleted.length ? { ok: true } as const : { ok: false, error: "missing" } as Failure;
      });
    },
    rateWord(id: string, seen: { box: number; dueOn: string }, remembered: boolean): Promise<Rating> {
      return run<Rating>(async (tx, userId) => {
        parseTaskId(id);
        if (!seen || typeof seen !== "object" || !Number.isInteger(seen.box) || seen.box < 0 || seen.box > 6
          || typeof remembered !== "boolean") invalid();
        parseRequiredDate(seen.dueOn);
        const [current] = await tx.select().from(lingoWords).where(owned(userId, id));
        if (!current) return { ok: false, error: "missing" };
        const today = localDate();
        if (current.box !== seen.box || current.dueOn !== seen.dueOn || current.dueOn > today)
          return { ok: false, error: "stale", word: word(current) };
        const { box, dueOn } = rated(current.box, today, remembered);
        const [saved] = await tx.update(lingoWords).set({ box, dueOn, updatedAt: new Date() }).where(owned(userId, id)).returning();
        return { ok: true, word: word(saved) };
      }, false);
    },
  };
}

const entryOwned = (userId: string, id: string) => and(eq(lingoEntries.userId, userId), eq(lingoEntries.id, id));
function entryText(value: unknown, limit: number): string {
  if (typeof value !== "string" || value.includes("\0") || value.length > limit) invalid();
  return value;
}
const summaryColumns = { id: lingoEntries.id, exam: lingoEntries.exam, kind: lingoEntries.kind, title: lingoEntries.title,
  topic: lingoEntries.topic, level: lingoEntries.level, revision: lingoEntries.revision, updatedAt: lingoEntries.updatedAt };
async function entrySummary(tx: Tx, row: Pick<typeof lingoEntries.$inferSelect, keyof typeof summaryColumns | "userId">): Promise<EntrySummary> {
  const links = await tx.select({ wordId: lingoEntryWords.wordId }).from(lingoEntryWords)
    .where(and(eq(lingoEntryWords.userId, row.userId), eq(lingoEntryWords.entryId, row.id)));
  return { id: row.id, exam: row.exam, kind: row.kind, title: row.title, topic: row.topic, level: row.level,
    revision: row.revision, updatedAt: row.updatedAt.toISOString(), wordIds: links.map(link => link.wordId) };
}
export async function getEntries(userId: string): Promise<EntrySummary[]> {
  return db.transaction(async tx => {
    const rows = await tx.select({ ...summaryColumns, userId: lingoEntries.userId }).from(lingoEntries)
      .where(eq(lingoEntries.userId, userId)).orderBy(desc(lingoEntries.updatedAt), desc(lingoEntries.id));
    const links = await tx.select({ entryId: lingoEntryWords.entryId, wordId: lingoEntryWords.wordId }).from(lingoEntryWords).where(eq(lingoEntryWords.userId, userId));
    return rows.map(({ userId: owner, ...row }) => { void owner; return { ...row, updatedAt: row.updatedAt.toISOString(), wordIds: links.filter(link => link.entryId === row.id).map(link => link.wordId) }; });
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
