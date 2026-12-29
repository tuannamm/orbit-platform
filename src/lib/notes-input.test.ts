import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNotesChange } from "./notes-input.ts";

const id = crypto.randomUUID();
const note = { kind: "note", revision: 0, title: "", body: "  code\n", folderId: null, tagIds: [id] };

test("notes preserve code indentation and accept only editable fields", () => {
  assert.deepEqual(parseNotesChange({ ...note, userId: "other", deletedAt: true }), { ...note, id: undefined });
  assert.deepEqual(parseNotesChange({ kind: "folder", name: "  Work ", parentId: id }),
    { kind: "folder", name: "Work", parentId: id, id: undefined });
});

test("notes reject malformed actions, empty input and invalid revisions or links", () => {
  for (const value of [null, {}, { kind: "deleteTag" }, { kind: "deleteNote", id }, { ...note, id },
    { ...note, tagIds: [id, id] }, { ...note, folderId: "bad" }, { ...note, body: "  " },
    { ...note, body: "a".repeat(100001) }, { kind: "tag", name: "\0" }, { kind: "folder", name: " " }]) {
    assert.equal(parseNotesChange(value), null);
  }
});

test("rich notes validate structure and links before storage", () => {
  const content = (href: string) => ({ type: "doc", content: [{ type: "paragraph", content: [
    { type: "text", text: "docs", marks: [{ type: "link", attrs: { href } }] },
  ] }] });
  assert(parseNotesChange({ ...note, document: content("https://example.com") }));
  for (const document of [content("javascript:alert(1)"), { type: "text", text: "unwrapped" },
    { type: "doc", content: [{ type: "script" }] }]) {
    assert.equal(parseNotesChange({ ...note, document }), null);
  }
  assert.deepEqual(parseNotesChange({ kind: "clearSamples" }), { kind: "clearSamples" });
});

test("wiki links use stable note IDs and a bounded plain text label", () => {
  const linked = (attrs: unknown) => ({ ...note, document: { type: "doc", content: [
    { type: "paragraph", content: [{ type: "wikiLink", attrs }] },
  ] } });
  assert(parseNotesChange(linked({ id, label: "Golang & SQL" })));
  for (const attrs of [{ id }, { id: "bad", label: "Other" }, { id, label: " " },
    { id, label: "x".repeat(201) }, { id, label: ["script"] }]) {
    assert.equal(parseNotesChange(linked(attrs)), null);
  }
});

test("media blocks require typed, bounded attributes and safe URLs", () => {
  const parse = (type: string, attrs: unknown) => parseNotesChange({ ...note, document: {
    type: "doc", content: [{ type, attrs }],
  } });
  const file = { id, name: "file", mime: "text/plain", size: 10 };
  for (const type of ["attachment", "pdf", "image"]) {
    assert(parse(type, file));
    assert.equal(parse(type, { ...file, id: "../wrong" }), null);
    assert.equal(parse(type, { ...file, size: -1 }), null);
  }
  const bookmark = { url: "https://example.com", title: "Page", description: "", image: "" };
  assert(parse("bookmark", bookmark));
  assert.equal(parse("bookmark", { ...bookmark, url: "javascript:alert(1)" }), null);
  assert.equal(parse("bookmark", { ...bookmark, image: "data:text/html,test" }), null);
  assert(parse("youtube", { id: "abc-DEF_123" }));
  assert.equal(parse("youtube", { id: "//bad.url/x" }), null);
});
