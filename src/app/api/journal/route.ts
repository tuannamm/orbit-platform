import { getUser } from "@/lib/session";
import { editJournal, photoKey, readJournal } from "@/lib/journal";
import { inspectImageHeader, IMAGE_MAX_SIDE } from "@/lib/file-validation";
import { defaultStorage as storage } from "@/lib/storage";
import { isValidIsoDate } from "@/lib/ui-dates";
import { formatLogError } from "@/lib/tasks";

const fail = (status: number) => new Response(null, { status });
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

async function handle(request: Request) {
  try {
    const user = await getUser();
    if (!user) return fail(401);
    const params = new URL(request.url).searchParams;
    const day = params.get("day");
    const photo = params.get("photo");
    if (!isValidIsoDate(day)) return fail(400);
    if (request.method === "GET" && photo) {
      const entry = await readJournal(user.id, day);
      if (!entry.photos.includes(photo)) return fail(404);
      const bytes = await storage.getObjectBytes(photoKey(photo));
      if (!bytes) return fail(404);
      return new Response(new Uint8Array(bytes), { headers: {
        ...headers, "Content-Type": photo.endsWith(".webp") ? "image/webp" : "image/jpeg",
      } });
    }
    // A tab left open after switching accounts must never write to the new account.
    if (request.headers.get("X-Orbit-Journal") !== user.id) return fail(403);
    if (request.method === "PATCH") {
      const data = await request.json().catch(() => null);
      if (typeof data?.favorite === "boolean") {
        await editJournal(user.id, day, { favorite: data.favorite });
      } else if (data?.mood === null || (Number.isInteger(data?.mood) && data.mood >= 1 && data.mood <= 5)) {
        await editJournal(user.id, day, { mood: data.mood });
      } else return fail(400);
      return new Response(null, { status: 204 });
    }
    if (request.method === "GET") return Response.json(await readJournal(user.id, day), { headers });
    if (request.method === "PUT") {
      const data = await request.json().catch(() => null);
      if (typeof data?.body !== "string" || data.body.length > 100000 || data.body.includes("\0") ||
          !Number.isSafeInteger(data.revision)) return fail(400);
      const row = await editJournal(user.id, day, { body: data.body, revision: data.revision });
      return row ? Response.json({ revision: row.revision }) : fail(409);
    }
    if (request.method === "DELETE") {
      if (!photo) return fail(400);
      const row = await editJournal(user.id, day, { remove: photo });
      if (!row) return fail(404);
      // The orphan sweep retries storage failures.
      await storage.deleteObject(photoKey(photo)).catch(e => console.error(formatLogError("journal.delete", e)));
      return Response.json(row.photos);
    }
    const type = request.headers.get("content-type");
    if (type !== "image/webp" && type !== "image/jpeg") return fail(415);
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > 4 * 1024 * 1024) return fail(413);
    const size = inspectImageHeader(type, new Uint8Array(bytes));
    if (!size || Math.max(size.width, size.height) > IMAGE_MAX_SIDE) return fail(400);
    const add = crypto.randomUUID() + (type === "image/webp" ? ".webp" : ".jpg");
    const key = photoKey(add);
    const upload = await storage.signUpload({ key, contentType: type, contentLength: bytes.byteLength });
    const result = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: bytes });
    if (!result.ok) return fail(502);
    const row = await editJournal(user.id, day, { add });
    if (!row) {
      await storage.deleteObject(key);
      return fail(409);
    }
    return Response.json(row.photos);
  } catch (error) {
    console.error(formatLogError("journal", error));
    return fail(500);
  }
}

export { handle as GET, handle as PATCH, handle as PUT, handle as POST, handle as DELETE };
