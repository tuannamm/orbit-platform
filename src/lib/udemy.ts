import { validLessons, type Lesson } from "./course.ts";

// shortcut: public course pages embed the curriculum in Next.js data. Reject incomplete results if that format changes.
export function readCurriculum(html: string) {
  const data = Array.from(html.matchAll(/self\.__next_f\.push\((\[1,.*?\])\)<\/script>/g),
    match => JSON.parse(match[1])[1]).join("");
  const marker = '"curriculum":{"sections":';
  const start = data.indexOf(marker);
  const end = data.indexOf('],"contentCounts":', start);
  if (start < 0 || end < 0) throw Error("No public curriculum");
  const sections = JSON.parse(data.slice(start + marker.length, end + 1));
  const lessons: Lesson[] = [];
  const chapters = new Set<string>();
  for (const section of sections) {
    const chapter = section.title.trim();
    if (!chapter || chapters.has(chapter)) throw Error("Invalid chapter");
    chapters.add(chapter);
    let count = 0;
    for (const item of section.items) {
      if (item.type !== "VIDEO_LECTURE" && item.type !== "ARTICLE_LECTURE") continue;
      count++;
      if (item.type !== "VIDEO_LECTURE") continue;
      lessons.push({ title: item.title, seconds: item.durationInSeconds, chapter });
    }
    if (section.lectureCount !== count) throw Error("Incomplete chapter");
  }
  if (!validLessons(lessons)) throw Error("Invalid lessons");
  return lessons;
}

export class UdemyError extends Error {
  readonly code: "udemyUrl" | "udemyFetch" | "udemyFormat";
  constructor(code: UdemyError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export function courseUrl(url: string) {
  let source: URL;
  try { source = new URL(url); } catch { throw new UdemyError("udemyUrl", "Invalid course URL"); }
  const slug = source.pathname.match(/^\/course\/([a-z0-9_-]+)\/?$/i)?.[1];
  if (!slug || !["www.udemy.com", "udemy.com"].includes(source.hostname) || source.protocol !== "https:") {
    throw new UdemyError("udemyUrl", "Invalid course URL");
  }
  return `https://www.udemy.com/course/${slug}/`;
}

export async function udemyVideos(url: string) {
  const signal = AbortSignal.timeout(15000);
  const load = (address: string) => fetch(address, { redirect: "manual", signal, cache: "no-store" });
  const address = courseUrl(url);
  let response = await load(address);
  const location = response.headers.get("location");
  if (response.status >= 300 && response.status < 400 && location) {
    await response.body?.cancel();
    const next = courseUrl(new URL(location, address).href);
    if (next !== address) response = await load(next);
  }
  if (!response.ok || !response.body) throw new UdemyError("udemyFetch", "Course unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "", size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 8000000) {
      await reader.cancel();
      throw Error("Course too large");
    }
    html += decoder.decode(value, { stream: true });
  }
  try {
    return readCurriculum(html + decoder.decode());
  } catch {
    throw new UdemyError("udemyFormat", "Incomplete chapter or unavailable curriculum");
  }
}
