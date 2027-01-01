import assert from "node:assert/strict";
import { test } from "node:test";
import { searchNotes, type SearchFilters } from "./notes-search.ts";
import type { NotesData } from "./notes-types.ts";

const base = { revision: 1, tagIds: [], folderId: null, createdAt: "2026-12-28T16:59:59Z", updatedAt: "2026-12-28T17:00:00Z" };
const data: NotesData = {
  folders: [{ id: "root", name: "Lập trình", parentId: null }, { id: "go", name: "Golang", parentId: "root" }],
  tags: [{ id: "b", name: "backend" }, { id: "r", name: "Đọc lại" }],
  notes: [
    { ...base, id: "a", title: "Inbox", body: "x ".repeat(160) + "Đồng bộ Redis".normalize("NFD") },
    { ...base, id: "b", title: "Redis lock", body: "Đồng bộ\nch := make(chan int)", folderId: "go", tagIds: ["b", "r"] },
    { ...base, id: "c", title: "Redis", body: "GET user:42", folderId: "root", tagIds: ["b"],
      document: { type: "doc", content: [{ type: "codeBlock", content: [{ type: "text", text: "GET user:42" }] }] } },
  ],
};

function ids(query: string, filters?: SearchFilters) {
  return searchNotes(data, query, filters).map(hit => hit.note.id);
}

test("matches literal code, title and body across words, ranking title before content", () => {
  assert.deepEqual(ids(""), ["a", "b", "c"]);
  assert.deepEqual(ids("REDIS"), ["c", "b", "a"]);
  assert.deepEqual(ids("redis dong"), ["b", "a"]);
  assert.deepEqual(ids("make(chan"), ["b"]);
  assert.deepEqual(ids("user:42"), ["c"]);
  assert.deepEqual(ids(".*"), []);
});

test("snippets retain source diacritics and center the actual match", () => {
  const hits = searchNotes(data, '"dong bo"');
  assert.equal(hits[0].snippet[0].text, "…");
  assert.equal(hits[0].snippet.find(part => part.match)?.text, "Đồng bộ".normalize("NFD"));
  assert.equal(hits[1].snippet.find(part => part.match)?.text, "Đồng bộ");
  assert.deepEqual(searchNotes(data, "redis")[0].title, [{ match: true, text: "Redis" }]);
});

test("combines exact tags, quoted folder paths, descendants and unfiled notes", () => {
  assert.deepEqual(ids('in:"lap trinh / Golang" #backend #"doc lai" redis'), ["b"]);
  assert.deepEqual(ids('in:"Lập trình"'), ["b", "c"]);
  assert.deepEqual(ids("in:golang", { tagId: "b", folderId: "root" }), ["b"]);
  assert.deepEqual(ids("", { folderId: "inbox" }), ["a"]);
  assert.deepEqual(ids("#unknown"), []);
});

test("date bounds are inclusive in Vietnam across the UTC day change", () => {
  const range = { from: "2026-12-29", to: "2026-12-29", tagId: "r" };
  assert.deepEqual(ids("", range), ["b"]);
  assert.deepEqual(ids("", { ...range, dateField: "createdAt" }), []);
  assert.deepEqual(ids("", { dateField: "createdAt", to: "2026-12-28", tagId: "r" }), ["b"]);
});

test("code filters include structured blocks, inline marks and legacy samples", () => {
  assert.deepEqual(ids("has:code"), ["b", "c"]);
  assert.deepEqual(ids("redis", { code: true }), ["c", "b"]);
  const sql = { ...data.notes[0], body: "EXPLAIN ANALYZE SELECT * FROM orders" };
  const inline = { ...data.notes[1], document: { type: "doc", content: [{ type: "text", marks: [{ type: "code" }] }] } };
  assert.equal(searchNotes({ ...data, notes: [sql, inline] }, "has:code").length, 2);
  assert.deepEqual(ids("has:image"), []);
  assert.deepEqual(ids("is:favorite"), []);
});

test("image and favorite operators check actual data, ignoring absent fields", () => {
  const example = { ...data.notes[0], favorite: true, document: { type: "doc", content: [{ type: "image" }] } };
  const blank = { ...data.notes[1], body: " ".repeat(100000) };
  const notes = [example, blank];
  assert.deepEqual(searchNotes({ ...data, notes }, "is:favorite has:image").map(hit => hit.note.id), ["a"]);
  assert.equal(searchNotes({ ...data, notes }, "has:code").length, 0);
});


test("image filter finds uploaded and linked images inside nested blocks", () => {
  const notes = ["image", "imageLink", "bookmark"].map((type, i) => ({ ...data.notes[i],
    document: { type: "doc", content: [{ type: "blockquote", content: [{ type, attrs: { url: "https://example.com/a.png" } }] }] },
  }));
  assert.deepEqual(searchNotes({ ...data, notes }, "has:image").map(hit => hit.note.id), ["a", "b"]);
});
