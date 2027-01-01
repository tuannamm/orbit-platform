import assert from "node:assert/strict";
import { after, test, type TestContext } from "node:test";
import { eq, sql } from "drizzle-orm";
import { lingoWords, user } from "../db/schema.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";
import { localDate } from "./tasks.ts";
import type { Word, WordFields } from "./lingo.ts";

const isolated = await createIsolatedTestDatabase("lingo");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
const { createLingoActions, getWords, countDue } = await import("./lingo-data.ts");
const { clearAppData } = await import("./clear-app-data.ts");
const { exportLingoData } = await import("./export.ts");
after(async () => { await db.$client.end(); await isolated.drop(); });

const fields: WordFields = { exam: "ielts", term: "word", reading: "", meaning: "nghĩa", partOfSpeech: "", topic: "", level: null,
  skills: [], collocations: "", synonyms: "", wordFamily: "", measureWord: "", example: "", exampleReading: "", exampleTranslation: "", imageUrl: "" };
async function setup(t: TestContext) {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  await db.insert(user).values([a, b].map(id => ({ id, name: id, email: `${id}@example.test` })));
  t.after(async () => { for (const id of [a, b]) await db.delete(user).where(eq(user.id, id)); });
  let revalidations = 0;
  const actions = (id: string | null) => createLingoActions({ getUser: async () => id ? { id } : null, revalidate: () => { revalidations++; } });
  return { a, b, first: actions(a), second: actions(b), anonymous: actions(null), revalidations: () => revalidations };
}
function saved(result: Awaited<ReturnType<ReturnType<typeof createLingoActions>["saveWord"]>>): Word {
  if (!result.ok) assert.fail(result.error);
  return result.word;
}

test("every action authenticates and isolates account ownership, reads and due counts", async t => {
  const { a, b, first, second, anonymous } = await setup(t);
  const own = saved(await first.saveWord(fields));
  const other = saved(await second.saveWord(fields));
  assert.deepEqual(await second.saveWord({ ...fields, id: own.id }), { ok: false, error: "missing" });
  assert.deepEqual(await second.deleteWord(own.id), { ok: false, error: "missing" });
  assert.deepEqual(await second.rateWord(own.id, own, true), { ok: false, error: "missing" });
  assert.equal((await first.saveWords("ielts", "new - meaning")).ok, true);
  assert.equal((await second.saveWords("ielts", "new - meaning")).ok, true);
  for (const result of [await anonymous.saveWord(fields), await anonymous.saveWords("ielts", "x - y"),
    await anonymous.deleteWord(own.id), await anonymous.rateWord(own.id, own, true)]) assert.deepEqual(result, { ok: false, error: "missing" });
  assert.equal((await getWords(a)).length, 2);
  assert.equal((await getWords(b)).length, 2);
  assert.equal((await getWords(b)).some(word => word.id === other.id), true);
  assert.equal(await countDue(a, localDate()), 2);
  assert.equal(await countDue(a, "2000-01-01"), 0);
});

test("runtime validation rejects malformed fields, ids, exams, ratings, and bulk input", async t => {
  const { first, revalidations } = await setup(t);
  const invalidFields = [null, {}, { ...fields, term: " " }, { ...fields, meaning: "" }, { ...fields, exam: "other" },
    { ...fields, term: "a\0" }, { ...fields, reading: 1 }, { ...fields, term: "x".repeat(201) },
    { ...fields, topic: "x".repeat(81) }, { ...fields, example: "x".repeat(1001) }, { ...fields, level: 8 },
    { ...fields, level: 1.5 }, { ...fields, skills: ["unknown"] }, { ...fields, skills: null }, { ...fields, id: "bad" },
    { ...fields, imageUrl: "http://example.com/x" }, { ...fields, imageUrl: "https://u:p@example.com" },
    { ...fields, imageUrl: "https://example.com/" + "x".repeat(2048) }, { ...fields, imageUrl: null }];
  for (const input of invalidFields) assert.deepEqual(await first.saveWord(input as WordFields), { ok: false, error: "invalid" });
  const own = saved(await first.saveWord(fields));
  for (const [seen, remembered] of [[null, true], [{ box: 7, dueOn: own.dueOn }, true], [{ box: 0, dueOn: "bad" }, true],
    [{ box: 0, dueOn: "2027-02-30" }, true], [own, "yes"]] as const) {
    assert.deepEqual(await first.rateWord(own.id, seen as typeof own, remembered as boolean), { ok: false, error: "invalid" });
  }
  assert.deepEqual(await first.deleteWord("bad"), { ok: false, error: "invalid" });
  assert.deepEqual(await first.rateWord("bad", own, true), { ok: false, error: "invalid" });
  for (const [exam, text] of [["bad", "x - y"], ["ielts", null], ["ielts", "x\0 - y"],
    ["ielts", Array.from({ length: 201 }, (_, i) => `${i} - meaning`).join("\n")]]) {
    assert.deepEqual(await first.saveWords(exam as "ielts", text as string), { ok: false, error: "invalid" });
  }
  assert.equal(revalidations(), 1);
});

test("save normalizes text and images, empties other exam fields, and edit preserves schedule", async t => {
  const { first, a } = await setup(t);
  const own = saved(await first.saveWord({ ...fields, term: " cafe\u0301 ", imageUrl: " https://EXAMPLE.com/a b ",
    level: 3, measureWord: "个", exampleReading: "pinyin", skills: ["writing", "writing"] }));
  assert.equal(own.term, "café");
  assert.equal(own.imageUrl, "https://example.com/a%20b");
  assert.deepEqual([own.level, own.measureWord, own.exampleReading, own.skills], [null, "", "", ["writing"]]);
  await db.update(lingoWords).set({ box: 4, dueOn: "2030-01-01" }).where(eq(lingoWords.userId, a));
  const edited = saved(await first.saveWord({ ...own, term: "edited" }));
  assert.deepEqual([edited.box, edited.dueOn], [4, "2030-01-01"]);
  const hsk = saved(await first.saveWord({ ...fields, exam: "hsk", topic: "ignored", skills: ["writing"],
    wordFamily: "ignored", collocations: "ignored", synonyms: "ignored", level: 7 }));
  assert.deepEqual([hsk.topic, hsk.skills, hsk.wordFamily, hsk.collocations, hsk.synonyms, hsk.level], ["", [], "", "", "", 7]);
  assert.equal((await getWords(a))[0].id, hsk.id);
});

test("duplicate saves and edits include HSK homographs and concurrent submissions", async t => {
  const { first } = await setup(t);
  const own = saved(await first.saveWord(fields));
  const duplicate = await first.saveWord({ ...fields, term: " WORD " });
  assert.deepEqual(duplicate, { ok: false, error: "duplicate", word: own });
  const other = saved(await first.saveWord({ ...fields, term: "other" }));
  assert.deepEqual(await first.saveWord({ ...other, term: own.term }), duplicate);
  const hsk = saved(await first.saveWord({ ...fields, exam: "hsk", term: "行", reading: "xíng" }));
  assert.equal((await first.saveWord({ ...fields, exam: "hsk", term: "行", reading: "háng" })).ok, true);
  assert.deepEqual(await first.saveWord({ ...fields, exam: "hsk", term: "行", reading: "XÍ NG" }), { ok: false, error: "duplicate", word: hsk });
  assert.equal((await first.saveWord({ ...fields, exam: "hsk", term: "行", reading: "" })).ok, false);
  const concurrent = await Promise.all([first.saveWord({ ...fields, term: "race" }), first.saveWord({ ...fields, term: "RACE" })]);
  assert.equal(concurrent.filter(result => result.ok).length, 1);
  assert.equal(concurrent.filter(result => !result.ok && result.error === "duplicate").length, 1);
});

test("bulk saves only new valid lines and enforces 200 nonempty lines and account limit", async t => {
  const { first, a } = await setup(t);
  saved(await first.saveWord(fields));
  const result = await first.saveWords("ielts", "word - duplicate\nnew — meaning — extra\nNEW\tduplicate\ninvalid\n");
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.words.length, 1);
  assert.equal(result.words[0].meaning, "meaning — extra");
  assert.equal(result.words[0].imageUrl, "");
  assert.deepEqual(await first.saveWords("ielts", "word - duplicate\ninvalid"), { ok: true, words: [] });
  const hsk = await first.saveWords("hsk", "行\txíng\tđi\n行\tháng\thàng");
  assert.equal(hsk.ok && hsk.words.length, 2);
  const twoHundred = await first.saveWords("ielts", Array.from({ length: 200 }, (_, i) => `bulk${i} - m\n`).join("\n"));
  assert.equal(twoHundred.ok && twoHundred.words.length, 200);
  await db.execute(sql`insert into lingo_words (user_id, exam, term, meaning, due_on) select ${a}, 'ielts', 'limit' || i, 'm', current_date from generate_series(1, 4795) i`);
  assert.deepEqual(await first.saveWords("ielts", "last - m\nover - m"), { ok: false, error: "limit" });
  assert.equal((await first.saveWords("ielts", "last - m")).ok, true);
  assert.equal((await getWords(a)).length, 5000);
  assert.deepEqual(await first.saveWord({ ...fields, term: "over" }), { ok: false, error: "limit" });
  const own = (await getWords(a)).find(word => word.term === "word")!;
  assert.equal((await first.saveWord({ ...own, meaning: "can edit at limit" })).ok, true);
});

test("ratings never advance twice or revalidate, while saves and deletes revalidate", async t => {
  const { first, a, revalidations } = await setup(t);
  const own = saved(await first.saveWord(fields));
  assert.equal(revalidations(), 1);
  const stale = await first.rateWord(own.id, { ...own, box: 1 }, true);
  assert.deepEqual(stale, { ok: false, error: "stale", word: own });
  const results = await Promise.all([first.rateWord(own.id, own, true), first.rateWord(own.id, own, true)]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.filter(result => !result.ok && result.error === "stale").length, 1);
  assert.equal(revalidations(), 1);
  const current = (await getWords(a))[0];
  assert.equal(current.box, 1);
  assert.deepEqual(await first.rateWord(own.id, own, true), { ok: false, error: "stale", word: current });
  assert.deepEqual(await first.rateWord(own.id, current, false), { ok: false, error: "stale", word: current });
  await db.update(lingoWords).set({ dueOn: localDate(), box: 5 }).where(eq(lingoWords.userId, a));
  const due = (await getWords(a))[0];
  const forgotten = await first.rateWord(due.id, due, false);
  assert.equal(forgotten.ok && forgotten.word.box, 1);
  assert.deepEqual(await first.rateWord(crypto.randomUUID(), own, true), { ok: false, error: "missing" });
  assert.equal(revalidations(), 1);
  saved(await first.saveWord({ ...own, meaning: "edited" }));
  assert.equal(revalidations(), 2);
  assert.equal((await first.saveWords("ielts", "new - meaning")).ok, true);
  assert.equal(revalidations(), 3);
  assert.deepEqual(await first.deleteWord(own.id), { ok: true });
  assert.equal(revalidations(), 4);
});

test("delete, clear and export preserve the other account and image URLs", async t => {
  const { first, second, a, b } = await setup(t);
  const own = saved(await first.saveWord({ ...fields, imageUrl: "https://example.com/image.png" }));
  saved(await second.saveWord(fields));
  const exported = await exportLingoData(a, new Date("2026-12-31T18:00:00Z"));
  assert.equal(exported.formatVersion, 1);
  assert.equal(exported.exportedAt, "2027-01-01T01:00:00.000+07:00");
  assert.deepEqual(exported.words, [own]);
  assert.equal(JSON.stringify(exported).includes("userId"), false);
  await clearAppData(a, "Lingo", "sample");
  assert.equal((await getWords(a)).length, 1);
  await clearAppData(a, "Lingo", "all");
  assert.deepEqual((await exportLingoData(a)).words, []);
  assert.equal((await getWords(b)).length, 1);
  const another = saved(await first.saveWord(fields));
  assert.deepEqual(await first.deleteWord(another.id), { ok: true });
  assert.deepEqual(await first.deleteWord(another.id), { ok: false, error: "missing" });
});
