import type { NotesChange } from "./notes-types.ts";

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && !value.includes("\0");
}

export function parseNotesChange(input: unknown): NotesChange | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { kind, id, parentId, folderId, name, title, body, tagIds, revision } = input as Record<string, unknown>;
  if (id !== undefined && !uuid(id)) return null;
  switch (kind) {
    case "tag":
    case "folder":
      if (!text(name, 60) || !name.trim()) return null;
      if (kind === "tag") return { kind, id, name: name.trim() };
      if (parentId !== null && !uuid(parentId)) return null;
      return { kind, id, name: name.trim(), parentId };
    case "deleteFolder":
    case "deleteTag":
      return id ? { kind, id } : null;
    case "note":
    case "deleteNote":
      if (typeof revision !== "number" || !Number.isSafeInteger(revision) || (id ? revision < 1 : revision !== 0)) return null;
      if (kind === "deleteNote") return id ? { kind, id, revision } : null;
      if (!text(title, 200) || !text(body, 100000) || (!title.trim() && !body.trim())) return null;
      if (folderId !== null && !uuid(folderId)) return null;
      if (!Array.isArray(tagIds) || tagIds.length > 100 || !tagIds.every(uuid) || new Set(tagIds).size !== tagIds.length) return null;
      return { kind, id, revision, title: title.trim(), body, folderId, tagIds };
    default:
      return null;
  }
}
