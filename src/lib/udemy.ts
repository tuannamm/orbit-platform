import { validLessons, type Lesson } from "./course.ts";

// shortcut: public course pages embed the curriculum in Next.js data. Reject incomplete results if that format changes.
function readCurriculum(html: string) {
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

export async function udemyVideos(url: string) {
  const source = new URL(url);
  const slug = source.pathname.match(/^\/course\/([a-z0-9_-]+)\/?$/i)?.[1];
  if (!slug || !["www.udemy.com", "udemy.com"].includes(source.hostname) || source.protocol !== "https:") {
    throw Error("Invalid course URL");
  }
  const response = await fetch(`https://www.udemy.com/course/${slug}/`, {
    redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store",
  });
  if (!response.ok || !response.body) throw Error("Course unavailable");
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
  return readCurriculum(html + decoder.decode());
}
