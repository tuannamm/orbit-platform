import { validMedia } from "./notes-media.ts";
import { getSchema, type JSONContent } from "@tiptap/core";
import { allowed, noteExtensions, uuid } from "./notes-extensions.ts";
import type { NotesChange } from "./notes-types.ts";

export { uuid };

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && !value.includes("\0");
}

const schema = getSchema(noteExtensions);

export function parseDocument(input: unknown, refused: readonly string[] = []): JSONContent | null {
  try {
    if (!input || typeof input !== "object" || Buffer.byteLength(JSON.stringify(input)) > 500000) return null;
    const doc = schema.nodeFromJSON(input);
    if (doc.type !== schema.topNodeType) return null;
    doc.check();
    let valid = true;
    doc.descendants(node => {
      if (refused.includes(node.type.name)) valid = false;
      for (const [key, value] of Object.entries(node.attrs)) {
        if (value == null) continue;
        if (key === "colwidth") {
          if (!Array.isArray(value) || !value.every(Number.isSafeInteger)) valid = false;
        } else if (!["number", "boolean", "string"].includes(typeof value)) valid = false;
      }
      if (!validMedia(node.type.name, node.attrs)) valid = false;
      if (node.type.name === "wikiLink" && (!uuid(node.attrs.id) || !text(node.attrs.label, 200) ||
        !node.attrs.label.trim() || node.marks.some(mark => mark.type.name === "link"))) valid = false;
      if (node.type.name === "heading" && ![1, 2, 3].includes(node.attrs.level)) valid = false;
      if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
        const { colspan, rowspan, align } = node.attrs;
        if (![colspan, rowspan].every(n => Number.isInteger(n) && n >= 1 && n <= 100)
          || (align && !["left", "center", "right"].includes(align))) valid = false;
      }
      for (const mark of node.marks) {
        if (mark.type.name !== "link") continue;
        const { href } = mark.attrs;
        if (typeof href !== "string" || !allowed(href)) valid = false;
        if (Object.values(mark.attrs).some(value => value != null && typeof value !== "string")) valid = false;
      }
    });
    return valid ? doc.toJSON() : null;
  } catch {
    return null;
  }
}

export function parseNotesChange(input: unknown): NotesChange | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { kind, id, target, after, document, parentId, folderId, name, title, body, tagIds, revision } = input as Record<string, unknown>;
  if (id !== undefined && !uuid(id)) return null;
  switch (kind) {
    case "clearSamples":
      return { kind };
    case "tag":
    case "folder":
      if (!text(name, 60) || !name.trim()) return null;
      if (kind === "tag") return { kind, id, name: name.trim() };
      if (parentId !== null && !uuid(parentId)) return null;
      return { kind, id, name: name.trim(), parentId };
    case "deleteFolder":
    case "deleteTag":
      return id ? { kind, id } : null;
    case "reorderFolder":
    case "reorderNote":
      return id && uuid(target) && id !== target && typeof after === "boolean" ? { kind, id, target, after } : null;
    case "moveFolder":
      return id && (parentId === null || uuid(parentId)) ? { kind, id, parentId } : null;
    case "moveNote":
    case "note":
    case "deleteNote":
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || (id ? revision < 1 : revision !== 0)) return null;
      if (kind === "deleteNote") return id ? { kind, id, revision } : null;
      if (kind === "moveNote") return id && (folderId === null || uuid(folderId)) ? { kind, id, revision, folderId } : null;
      if (!text(title, 200) || !text(body, 100000) || (!title.trim() && !body.trim())) return null;
      if (folderId !== null && !uuid(folderId)) return null;
      if (!Array.isArray(tagIds) || tagIds.length > 100 || !tagIds.every(uuid) || new Set(tagIds).size !== tagIds.length) return null;
      const note = { kind, id, revision, title, body, folderId, tagIds } as const;
      if (document == null) return note;
      const parsed = parseDocument(document);
      return parsed ? { ...note, document: parsed } : null;
    default:
      return null;
  }
}
