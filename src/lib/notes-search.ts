import type { JSONContent } from "@tiptap/core";
import type { Note, NotesData } from "./notes-types.ts";
import { localDate } from "./tasks.ts";

export type SearchFilters = {
  folderId?: string;
  tagId?: string;
  dateField?: "createdAt" | "updatedAt";
  from?: string;
  to?: string;
  code?: boolean;
};
export type SearchPart = { text: string; match: boolean };
export type SearchHit = { note: Note; title: SearchPart[]; snippet: SearchPart[] };

function fold(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\u0111/g, "d");
}

function hasLegacyCode(body: string) {
  // Phase 1 stored snippets as text, so only detect fenced code and clear Go/SQL examples.
  return body.split("\n").some(raw => {
    const line = raw.trimStart();
    return line.startsWith("```") ||
      (line.includes(":=") && /^\w+\s*:=\s*make\(/.test(line)) ||
      (/^(?:explain +analyze +)?select /i.test(line) && / from +\S/i.test(line));
  });
}

function contains(node: JSONContent, type: "image" | "codeBlock"): boolean {
  return node.type === type || (type === "image" && node.type === "imageLink") || (type === "codeBlock" && !!node.marks?.some(mark => mark.type === "code")) ||
    !!node.content?.some(child => contains(child, type));
}

function highlight(source: string, folded: string, terms: string[], preview = false): SearchPart[] {
  // A combining mark or a decomposed character can change offsets after folding.
  const offsets: number[] = [];
  if (source.length !== folded.length && terms.length) {
    for (const part of source.matchAll(/\P{M}\p{M}*/gu)) {
      for (let i = fold(part[0]).length; i > 0; i--) offsets.push(part.index);
    }
    offsets.push(source.length);
  }
  const first = terms.map(term => folded.indexOf(term)).filter(index => index >= 0);
  const at = first.length ? Math.min(...first) : 0;
  const start = preview ? Math.max(0, (offsets[at] ?? at) - 38) : 0;
  const end = preview ? Math.min(source.length, start + 190) : source.length;
  const parts: SearchPart[] = [];
  let cursor = start;
  if (start) parts.push({ text: "…", match: false });
  for (let i = at; i < folded.length && terms.length; i++) {
    const pos = offsets[i] ?? i;
    if (pos >= end) break;
    const match = terms.find(term => folded.startsWith(term, i));
    if (!match) continue;
    if (pos > cursor) parts.push({ text: source.slice(cursor, pos), match: false });
    const next = Math.min(end, offsets[i + match.length] ?? i + match.length);
    parts.push({ text: source.slice(pos, next), match: true });
    cursor = next;
    i += match.length - 1;
  }
  if (cursor < end) parts.push({ text: source.slice(cursor, end), match: false });
  if (end < source.length) parts.push({ text: "…", match: false });
  return parts;
}

export function parseSearch(data: NotesData, query: string, filters: SearchFilters) {
  const terms: string[] = [];
  const tags = filters.tagId ? [filters.tagId] : [];
  const folders = new Map(data.folders.map(f => [f.id, f]));
  const folderPaths: string[][] = [];
  let code = filters.code, image = false, favorite = false;
  for (const [token] of fold(query).matchAll(/(?:in:|#)?"[^"]+"|\S+/g)) {
    const value = token.replace(/^((?:in:|#)?)"(.+)"$/, "$1$2");
    if (token === "has:code") code = true;
    else if (token === "has:image") image = true;
    else if (token === "is:favorite") favorite = true;
    else if (token.startsWith("in:") && value.length > 3) folderPaths.push(value.slice(3).split("/").map(part => part.trim()));
    else if (token.startsWith("#") && value.length > 1) {
      const tag = data.tags.find(t => fold(t.name) === value.slice(1));
      if (!tag) return null;
      tags.push(tag.id);
    } else if (value) terms.push(value);
  }

  const phrase = terms.join(" ");
  terms.sort((a, b) => b.length - a.length);
  const folderIds = filters.folderId === "inbox" ? [] : filters.folderId || folderPaths.length
    ? data.folders.filter(item => {
      const path = [];
      let folder = folders.get(item.id);
      while (folder) {
        path.push(folder);
        folder = folder.parentId ? folders.get(folder.parentId) : undefined;
      }
      if (filters.folderId && !path.some(f => f.id === filters.folderId)) return false;
      const names = path.reverse().map(f => fold(f.name));
      return folderPaths.every(target =>
        names.some((_, i) => target.every((part, j) => names[i + j] === part))
      );
    }).map(item => item.id) : undefined;
  if (filters.folderId === "inbox" && folderPaths.length) return null;
  return { phrase, terms, tags, folderIds, code, image, favorite };
}

export function searchPreview(note: Note, terms: string[]): SearchHit {
  const body = note.body.replace(/\s+/g, " ");
  return { note, title: highlight(note.title, fold(note.title), terms), snippet: highlight(body, fold(body), terms, true) };
}

export function searchNotes(data: NotesData, query: string, filters: SearchFilters = {}): SearchHit[] {
  const parsed = parseSearch(data, query, filters);
  if (!parsed) return [];
  const { phrase, terms, tags, folderIds, code, image, favorite } = parsed;
  const hits = [];
  for (const note of data.notes) {
    if (!tags.every(tag => note.tagIds.includes(tag))) continue;
    if (filters.folderId === "inbox" ? note.folderId : folderIds && !folderIds.includes(note.folderId ?? "")) continue;
    if (filters.from || filters.to) {
      const timestamp = note[filters.dateField ?? "updatedAt"];
      if (!timestamp) continue;
      const day = localDate(new Date(timestamp));
      if ((filters.from && day < filters.from) || (filters.to && day > filters.to)) continue;
    }
    if (favorite && !("favorite" in note && note.favorite === true)) continue;
    if (image && !(note.document && contains(note.document, "image"))) continue;
    if (code && !(note.document ? contains(note.document, "codeBlock") : hasLegacyCode(note.body))) continue;

    const title = fold(note.title);
    const body = note.body.replace(/\s+/g, " ");
    const folded = terms.length ? fold(body) : "";
    if (!terms.every(term => title.includes(term) || folded.includes(term))) continue;
    const rank = !phrase ? 0 : title === phrase ? 4 : title.includes(phrase) ? 3 :
      terms.every(term => title.includes(term)) ? 2 : terms.some(term => title.includes(term)) ? 1 : 0;
    hits.push({ rank, ...searchPreview(note, terms) });
  }
  return hits.sort((a, b) => b.rank - a.rank);
}
