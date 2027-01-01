import assert from "node:assert/strict";
import { test } from "node:test";
import { validMedia } from "./notes-media.ts";
import { parseDocument, parseNotesChange } from "./notes-input.ts";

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


test("image links use the same HTTPS validation in the editor and server parser", () => {
  const parse = (url: unknown) => parseNotesChange({ ...note,
    document: { type: "doc", content: [{ type: "imageLink", attrs: { url } }] },
  });
  const prefix = "https://example.com/";
  for (const url of [prefix + "image.png?size=2#photo", "https://例え.jp/画像.png", "HTTPS://example.com/image",
    prefix + "a".repeat(2048 - prefix.length)]) {
    assert.equal(validMedia("imageLink", { url }), true);
    const parsed = parse(url);
    assert(parsed && parsed.kind === "note");
    assert.deepEqual(JSON.parse(JSON.stringify(parsed.document)), { type: "doc", content: [{ type: "imageLink", attrs: { url } }] });
  }
  for (const url of ["", null, 12, "/image.png", "//example.com/image.png", "https://", "http://example.com/image.png",
    "data:image/png;base64,a", "blob:https://example.com/id", "javascript:alert(1)", "ftp://example.com/a",
    "https://user@example.com/a", "https://:pass@example.com/a", "https://user:pass@example.com/a",
    prefix + "a".repeat(2049 - prefix.length)]) {
    assert.equal(validMedia("imageLink", { url }), false);
    assert.equal(parse(url), null);
  }
});

test("Knowledge document restrictions apply at every depth without changing Notes", () => {
  const refused = ["image", "pdf", "attachment", "wikiLink"];
  for (const type of refused) {
    const attrs = type === "wikiLink" ? { id, label: "Note" } : { id, name: "file", mime: "text/plain", size: 10 };
    let node: import("@tiptap/core").JSONContent = { type, attrs };
    if (type === "wikiLink") node = { type: "paragraph", content: [node] };
    for (let depth = 0; depth < 5; depth++) {
      const document = { type: "doc", content: [node] };
      assert(parseDocument(document));
      assert.equal(parseDocument(document, refused), null);
      node = { type: "blockquote", content: [node] };
    }
  }
  for (const node of [{ type: "imageLink", attrs: { url: "https://example.com/image.png" } },
    { type: "youtube", attrs: { id: "abc-DEF_123" } },
    { type: "bookmark", attrs: { url: "https://example.com", title: "Page", description: "", image: "" } }]) {
    assert(parseDocument({ type: "doc", content: [node] }, refused));
  }
});
