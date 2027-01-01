import type { JSONContent } from "@tiptap/core";

export type Exam = "ielts" | "hsk";
export const SKILLS = ["writing", "speaking", "reading", "listening"] as const;
export type Skill = (typeof SKILLS)[number];
export type WordFields = { exam: Exam; term: string; reading: string; meaning: string; partOfSpeech: string;
  topic: string; level: number | null; skills: Skill[]; collocations: string; synonyms: string; wordFamily: string;
  measureWord: string; example: string; exampleReading: string; exampleTranslation: string; imageUrl: string };
export type Word = WordFields & { id: string; box: number; dueOn: string };
export type WordStatus = "new" | "learning" | "mastered";
export type BulkLine = { line: string; state: "new" | "duplicate" | "invalid"; term: string; reading: string; meaning: string };
export const STEPS: readonly number[] = [1, 3, 7, 14, 30, 60];
export const BULK_LIMIT = 200;
export const LIMITS = { term: 200, reading: 200, meaning: 500, partOfSpeech: 60, topic: 80, measureWord: 60, long: 1000 };

export function wordStatus(box: number): WordStatus {
  return box === 0 ? "new" : box === 6 ? "mastered" : "learning";
}

export function rated(box: number, today: string, remembered: boolean): { box: number; dueOn: string; days: number } {
  const days = remembered ? STEPS[Math.min(box, 5)] : 1;
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return { box: remembered ? Math.min(box + 1, 6) : 1, dueOn: date.toISOString().slice(0, 10), days };
}

const normalized = (value: string) => value.trim().normalize("NFC").toLowerCase();
const readingKey = (value: string) => normalized(value).replace(/\s/gu, "");
export function findDuplicate<T extends Pick<Word, "id" | "exam" | "term" | "reading">>(words: T[], word: { id?: string; exam: Exam; term: string; reading: string }): T | undefined {
  return words.find(item => item.id !== word.id && item.exam === word.exam && normalized(item.term) === normalized(word.term)
    && (word.exam === "ielts" || !readingKey(item.reading) || !readingKey(word.reading) || readingKey(item.reading) === readingKey(word.reading)));
}

export function parseBulk(text: string, exam: Exam, words: Word[]): BulkLine[] {
  const seen: Pick<Word, "id" | "exam" | "term" | "reading">[] = [...words];
  return text.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const separators = [...line.matchAll(/\t|\s+[-–—]\s+/gu)].slice(0, exam === "hsk" ? 2 : 1);
    const parts: string[] = [];
    let start = 0;
    for (const match of separators) {
      parts.push(line.slice(start, match.index));
      start = match.index + match[0].length;
    }
    parts.push(line.slice(start));
    const term = (parts.shift() ?? "").trim().normalize("NFC");
    const reading = exam === "hsk" ? (parts.shift() ?? "").trim().normalize("NFC") : "";
    const meaning = parts.join(" - ").trim().normalize("NFC");
    const invalid = !term || !meaning || (exam === "hsk" && !reading) || line.includes("\0")
      || [...term].length > LIMITS.term || [...reading].length > LIMITS.reading || [...meaning].length > LIMITS.meaning;
    const state = invalid ? "invalid" : findDuplicate(seen, { exam, term, reading }) ? "duplicate" : "new";
    if (state === "new") seen.push({ id: `bulk-${seen.length}`, exam, term, reading });
    return { line, state, term, reading, meaning };
  });
}

const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
export function matchesWord(word: Word, query: string): boolean {
  const key = fold(query.trim());
  return [word.term, word.meaning, word.reading].some(value => fold(value).includes(key))
    || fold(word.reading).replace(/\s/gu, "").includes(key.replace(/\s/gu, ""));
}

export function imageAddress(raw: string): string | null {
  const clean = raw.trim();
  if (!clean || [...clean].length > 2048 || clean.includes("\0")) return null;
  try {
    const url = new URL(clean);
    return url.protocol === "https:" && !url.username && !url.password && [...url.href].length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

export const KINDS = ["grammar", "pattern", "mistake", "idea"] as const;
export type Kind = (typeof KINDS)[number];
export type EntrySummary = { id: string; exam: Exam; kind: Kind; title: string; topic: string; level: number | null; wordIds: string[]; revision: number; updatedAt: string };
export type Entry = EntrySummary & { body: string; document: JSONContent };
export type EntryInput = { id?: string; revision: number; exam: Exam; kind: Kind; title: string; topic: string; level: number | null; wordIds: string[]; body: string; document: JSONContent };
export const ENTRY_LIMITS = { title: 200, topic: 80, body: 100000, words: 50, entries: 1000 };
