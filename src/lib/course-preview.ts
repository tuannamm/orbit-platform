import { createHash } from "node:crypto";
import { validLessons } from "./course.ts";
import { COURSE_PREVIEW_PREFIX, COURSE_PREVIEW_TTL, defaultStorage } from "./storage.ts";
import { courseUrl, udemyVideos } from "./udemy.ts";
export { UdemyError } from "./udemy.ts";

// Only public video metadata goes into the cache. Never store coupons, HTML or user edits.
export async function coursePreview(url: string, storage = defaultStorage) {
  const address = courseUrl(url);
  const key = COURSE_PREVIEW_PREFIX + createHash("sha256").update(address).digest("hex");
  let lessons;
  try {
    lessons = await udemyVideos(address);
  } catch (error) {
    if (!storage.isConfigured()) throw error;
    const bytes = await storage.getObjectBytes(key).catch(() => null);
    if (!bytes) throw error;
    const saved = JSON.parse(new TextDecoder().decode(bytes));
    if (!(saved.expires > Date.now()) || !validLessons(saved.lessons)) throw error;
    return { lessons: saved.lessons, cached: true };
  }
  if (storage.isConfigured()) {
    try {
      const body = JSON.stringify({ expires: Date.now() + COURSE_PREVIEW_TTL, lessons });
      const upload = await storage.signUpload({ key, contentType: "application/json", contentLength: Buffer.byteLength(body) });
      await fetch(upload.url, { method: "PUT", headers: upload.headers, body, signal: AbortSignal.timeout(3000) });
    } catch { /* A cache failure must not prevent previewing the live result. */ }
  }
  return { lessons, cached: false };
}
