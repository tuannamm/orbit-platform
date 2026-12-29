import type { JSONContent } from "@tiptap/core";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, type Tx } from "../db/index.ts";
import { noteFiles } from "../db/schema.ts";
import { buildContentDisposition, extensionOf, inspectImageHeader, inspectOoxmlZip, inspectPdfHeader,
  isAllowedMime, isImageMime, sanitizeFileName, validateDeclaredFile } from "./file-validation.ts";
import { defaultStorage as storage } from "./storage.ts";
import { formatLogError } from "./tasks.ts";

const maxSize = 4 * 1024 * 1024;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const noteFileKey = (id: string) => "notes/" + id;
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const fail = (status: number) => new Response(null, { status, headers: privateHeaders });

export async function uploadNoteFile(request: Request, userId: string) {
  if (request.headers.get("X-Orbit-Notes") !== userId) return fail(403);
  if (!storage.isConfigured()) return fail(503);
  if (Number(request.headers.get("content-length")) > maxSize + 65536) return fail(413);
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return fail(400);
  if (file.size > maxSize) return fail(413);
  const bytes = await file.arrayBuffer();
  const data = new Uint8Array(bytes);
  let name, mime = file.type;
  try {
    name = sanitizeFileName(file.name);
    if (name.length > 200) return fail(400);
    if ([".txt", ".md", ".csv"].includes(extensionOf(name))) {
      if (data.includes(0)) return fail(400);
      new TextDecoder("utf-8", { fatal: true }).decode(data);
      mime = "text/plain";
    } else {
      if (!isAllowedMime(mime)) return fail(415);
      const dimensions = isImageMime(mime) ? inspectImageHeader(mime, data) : null;
      validateDeclaredFile({ name, type: mime, size: file.size, ...dimensions });
      if (!isImageMime(mime) && !(mime === "application/pdf" ? inspectPdfHeader(data) : inspectOoxmlZip(mime, data))) return fail(400);
    }
  } catch { return fail(400); }

  const meta = { id: crypto.randomUUID(), name, mime, size: file.size };
  const key = noteFileKey(meta.id);
  try {
    const upload = await storage.signUpload({ key, contentType: mime, contentLength: file.size });
    const result = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: bytes, signal: AbortSignal.timeout(20000) });
    if (!result.ok) return fail(502);
    await db.insert(noteFiles).values({ ...meta, userId });
    return Response.json(meta, { headers: privateHeaders });
  } catch (error) {
    // Ambiguous commits must keep their object. The orphan sweep retries cleanup.
    console.error(formatLogError("notes.upload", error));
    return fail(502);
  }
}

export async function readNoteFile(userId: string, id: string, download: boolean) {
  if (!uuid.test(id)) return fail(404);
  try {
    const [file] = await db.select().from(noteFiles).where(and(eq(noteFiles.id, id), eq(noteFiles.userId, userId)));
    if (!file) return fail(404);
    const bytes = await storage.getObjectBytes(noteFileKey(id));
    if (!bytes || bytes.length !== file.size) return fail(404);
    const inline = !download && (isImageMime(file.mime) || file.mime === "application/pdf");
    return new Response(new Uint8Array(bytes), { headers: {
      ...privateHeaders, "Content-Type": file.mime,
      "Content-Disposition": buildContentDisposition(file.name, inline ? "inline" : "attachment"),
      "Cross-Origin-Resource-Policy": "same-origin", "Content-Security-Policy": "frame-ancestors 'self'",
    } });
  } catch (error) {
    console.error(formatLogError("notes.readFile", error));
    return fail(502);
  }
}

export async function validateNoteFiles(tx: Tx, userId: string, document: JSONContent | null | undefined) {
  const nodes: JSONContent[] = [];
  function visit(node: JSONContent) {
    if (["image", "pdf", "attachment"].includes(node.type ?? "")) nodes.push(node);
    node.content?.forEach(visit);
  }
  if (document) visit(document);
  if (!nodes.length) return true;
  const ids = [...new Set(nodes.map(n => n.attrs?.id))];
  if (!ids.every(id => typeof id === "string" && uuid.test(id))) return false;
  const files = await tx.select().from(noteFiles)
    .where(and(eq(noteFiles.userId, userId), inArray(noteFiles.id, ids))).for("share");
  const byId = new Map(files.map(f => [f.id, f]));
  return nodes.every(({ type, attrs }) => {
    const file = byId.get(attrs?.id);
    return !!file && file.name === attrs?.name && file.mime === attrs.mime && file.size === attrs.size &&
      (type === "attachment" || (type === "pdf" ? file.mime === "application/pdf" : isImageMime(file.mime)));
  });
}

export async function pruneNoteFiles(nowMs: number) {
  // Lock before checking references so a concurrent save cannot lose its object.
  await db.transaction(async tx => {
    const stale = await tx.select({ id: noteFiles.id }).from(noteFiles)
      .where(lt(noteFiles.createdAt, new Date(nowMs - 7 * 86400000))).for("update", { skipLocked: true });
    if (stale.length) await tx.delete(noteFiles).where(and(inArray(noteFiles.id, stale.map(f => f.id)),
      sql`not exists (select 1 from notes n where n.user_id = note_files.user_id and
        jsonb_path_exists(n.document, '$.** ? (@.attrs.id == $id)', jsonb_build_object('id', note_files.id)))`));
  });
}
