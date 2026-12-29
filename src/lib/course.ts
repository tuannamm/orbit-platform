export type Lesson = { title: string; seconds: number; chapter: string; youtubeId?: string };

export function youtubeIds(notes: string) {
  const matches = notes.matchAll(/\bhttps?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/gi);
  return [...new Set(Array.from(matches, match => match[1]))];
}

export function youtubeLink(notes: string) {
  const [id] = youtubeIds(notes);
  return id ? "https://www.youtube.com/watch?v=" + id : null;
}

export function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (minutes >= 60 ? Math.floor(minutes / 60) + ":" + pad(minutes % 60) : minutes) + ":" + pad(seconds % 60);
}

export function videoSeconds(text: unknown) {
  if (typeof text !== "string" || !/^(?:\d{1,2}:[0-5]\d|\d{1,3}):[0-5]\d$/.test(text)) return 0;
  const parts = text.split(":").map(Number);
  if (parts.length === 3 && parts[1] >= 60) return 0;
  const seconds = parts.reduce((sum, part) => sum * 60 + part, 0);
  return seconds <= 86400 ? seconds : 0;
}

export function validLessons(rows: unknown): rows is Lesson[] {
  return Array.isArray(rows) && rows.length > 0 && rows.length <= 1000 &&
    rows.every(row => row && typeof row.title === "string" && row.title.trim() && row.title.length <= 500 &&
      typeof row.chapter === "string" && [...row.chapter].length <= 80 &&
      (row.youtubeId === undefined || (typeof row.youtubeId === "string" && /^[\w-]{11}$/.test(row.youtubeId))) &&
      Number.isInteger(row.seconds) && row.seconds > 0 && row.seconds <= 86400) &&
    new Set(rows.map(row => row.chapter)).size <= 100;
}

export function parseOutline(text: string) {
  const lessons: Lesson[] = [];
  const unresolved: string[] = [];
  const skipped: string[] = [];
  function untimed(title: string) {
    if (/^(?:quiz\b|câu hỏi ôn tập(?: chương)?$|(?:đề bài )?(?:final )?assignment\b)/i.test(title)) skipped.push(title);
    else unresolved.push(title);
  }
  let chapter = "", pending = "";
  for (const line of text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
    if (/^\d+\s+(?:phần|sections?)\s*[•·]\s*\d+\s+(?:bài giảng|lectures?)/i.test(line)) continue;
    if (/^\d+\s*(lectures?|bài giảng|bài học|videos?)\b/i.test(line) || /^(play|preview|start|phát|xem trước|bắt đầu)$/i.test(line)) continue;
    const section = line.match(/^(?:section|chapter|phần|chương)\s*\d+\s*[:.-]\s*(.+)|^#\s+(.+)/i);
    const duration = line.match(/(?:^|\s)(\d+(?::\d\d){1,2})$/);
    const title = duration ? line.slice(0, duration.index).trim() : line;
    if (pending && (section || title)) untimed(pending);
    if (section) {
      chapter = section[1] || section[2];
      pending = "";
    } else if (duration) {
      const seconds = videoSeconds(duration[1]);
      if (seconds && (title || pending)) lessons.push({ title: title || pending, chapter, seconds });
      else unresolved.push([pending, line].filter(Boolean).join(" "));
      pending = "";
    } else pending = line;
  }
  if (pending) untimed(pending);
  return { lessons, unresolved, skipped };
}

const HEADING = /^(?:episode|ep|chapter|section|part|module|phần|chương|tập)\.?\s*\d+/i;

function timestamp(text: string) {
  return /^(?:\d{1,2}:[0-5]\d|\d{1,3}):[0-5]\d$/.test(text) ? text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) : null;
}

/** Timestamps of one video, plain or as Markdown links. A lesson lasts until the next timestamp, the last one until the end. */
export function parseTimeline(text: string, total: string): { lessons: Lesson[]; issue: "" | "empty" | "order" | "total"; title: string } {
  const rows = text.normalize("NFC").split(/\r?\n/).flatMap(line => {
    const match = line.trim().match(/^(?:[-*•]\s*)?[[(]?(\d+(?::\d\d){1,2})[\])]?(?:\(https?:[^)]*\))?[\s–—|-]+(.+)$/);
    const at = match && timestamp(match[1]);
    return match && at !== null ? [{ at, title: match[2].trim() }] : [];
  });
  if (!rows.length) return { lessons: [], issue: "empty", title: "" };
  const grouped = rows.some(row => !HEADING.test(row.title));
  const end = timestamp(total.trim());
  const lessons: Lesson[] = [];
  let chapter = "";
  for (const [i, { at, title }] of rows.entries()) {
    if (grouped && HEADING.test(title)) chapter = [...title].slice(0, 80).join("");
    const next = i + 1 < rows.length ? rows[i + 1].at : end;
    if (next === null || next <= at!) return { lessons: [], issue: i + 1 < rows.length ? "order" : "total", title: rows[i + 1]?.title ?? title };
    lessons.push({ title, seconds: next - at!, chapter });
  }
  return { lessons, issue: "", title: "" };
}
