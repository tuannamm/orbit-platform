import assert from "node:assert/strict";
import { test } from "node:test";
import { findDuplicate, imageAddress, matchesWord, parseBulk, rated, wordStatus, type Word } from "./lingo.ts";

const word: Word = { id: "one", exam: "hsk", term: "你好", reading: "nǐ hǎo", meaning: "đẹp, xin chào", partOfSpeech: "",
  topic: "", level: null, skills: [], collocations: "", synonyms: "", wordFamily: "", measureWord: "", example: "",
  exampleReading: "", exampleTranslation: "", imageUrl: "", box: 0, dueOn: "2027-01-01" };

test("remember uses every box interval, forget resets every box, and statuses match", () => {
  for (const [box, days] of [1, 3, 7, 14, 30, 60, 60].entries()) {
    const expected = new Date("2027-01-01T00:00:00Z");
    expected.setUTCDate(expected.getUTCDate() + days);
    assert.deepEqual(rated(box, "2027-01-01", true), { box: Math.min(box + 1, 6), dueOn: expected.toISOString().slice(0, 10), days });
    assert.deepEqual(rated(box, "2027-01-01", false), { box: 1, dueOn: "2027-01-02", days: 1 });
    assert.equal(wordStatus(box), box === 0 ? "new" : box === 6 ? "mastered" : "learning");
  }
});

test("rating crosses month, year and leap day boundaries", () => {
  for (const [today, due] of [["2027-01-31", "2027-02-01"], ["2027-12-31", "2028-01-01"],
    ["2028-02-28", "2028-02-29"], ["2028-02-29", "2028-03-01"], ["2027-02-28", "2027-03-01"]]) {
    assert.equal(rated(0, today, true).dueOn, due);
  }
});

test("duplicates respect exam, id, case, NFC, HSK reading spaces and tones", () => {
  const words = [{ ...word, term: "行", reading: "XÍ NG" }, { ...word, id: "two", exam: "ielts" as const, term: "Café" }];
  assert.equal(findDuplicate(words, { exam: "hsk", term: "行", reading: "xíng" })?.id, "one");
  assert.equal(findDuplicate(words, { exam: "hsk", term: "行", reading: "háng" }), undefined);
  assert.equal(findDuplicate(words, { exam: "hsk", term: "行", reading: "xing" }), undefined);
  assert.equal(findDuplicate(words, { exam: "hsk", term: "行", reading: "" })?.id, "one");
  assert.equal(findDuplicate([{ ...word, reading: "" }], word)?.id, undefined);
  assert.equal(findDuplicate([{ ...word, reading: "" }], { ...word, id: undefined })?.id, "one");
  assert.equal(findDuplicate(words, { exam: "ielts", term: " CAFE\u0301 ", reading: "ignored" })?.id, "two");
  assert.equal(findDuplicate(words, { exam: "hsk", term: "café", reading: "" }), undefined);
});

test("bulk parses every separator, preserves meaning separators and marks every state", () => {
  for (const separator of ["\t", " - ", " – ", " — "]) {
    const lines = parseBulk(` hello${separator}xin chào - bạn\nhello${separator}again\nmissing\n${"x".repeat(201)}${separator}long\n\n`, "ielts", []);
    assert.deepEqual(lines.map(line => line.state), ["new", "duplicate", "invalid", "invalid"]);
    assert.equal(lines[0].meaning, "xin chào - bạn");
    const hsk = parseBulk(`你好${separator}nǐ hǎo${separator}xin chào\n行${separator}xíng${separator}đi\n行${separator}háng${separator}hàng\n行${separator}xí ng${separator}đi\n你好${separator}${separator}missing`, "hsk", [word]);
    assert.deepEqual(hsk.map(line => line.state), ["duplicate", "new", "new", "duplicate", "invalid"]);
  }
  assert.equal(parseBulk("x - " + "a".repeat(501), "ielts", [])[0].state, "invalid");
  assert.equal(parseBulk("x\t" + "a".repeat(201) + "\tm", "hsk", [])[0].state, "invalid");
  assert.equal(parseBulk("x - m\0", "ielts", [])[0].state, "invalid");
});

test("search folds case, diacritics, đ and pinyin spaces", () => {
  for (const query of ["你好", "NI HAO", "nihao", "nǐhǎo", "dep", "XIN CHAO", "  "]) assert.equal(matchesWord(word, query), true, query);
  assert.equal(matchesWord(word, "missing"), false);
});

test("image addresses accept normalized absolute HTTPS only", () => {
  assert.equal(imageAddress(" https://EXAMPLE.com/a b "), "https://example.com/a%20b");
  assert.equal(imageAddress("https://例子.测试/image.png"), "https://xn--fsqu00a.xn--0zwm56d/image.png");
  for (const address of ["", "/image.png", "http://example.com", "data:image/png;base64,AA", "blob:https://example.com/x",
    "javascript:alert(1)", "https://user@example.com", "https://:pass@example.com", "not a url", "https://x.test/\0", "https://x.test/" + "a".repeat(2048)]) {
    assert.equal(imageAddress(address), null, address);
  }
});
