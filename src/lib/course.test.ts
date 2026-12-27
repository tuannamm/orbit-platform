import { udemyVideos } from "./udemy.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, parseOutline, parseTimeline, validLessons, videoSeconds, youtubeLink } from "./course.ts";
import { playlist } from "./youtube.ts";

test("course durations preserve seconds, including short lessons and hours", () => {
  for (const n of [1, 59, 60, 320, 3601, 86400]) assert.equal(videoSeconds(clock(n)), n);
  for (const value of ["0:00", "1:60", "24:00:01", "1:60:12", "12"]) assert.equal(videoSeconds(value), 0);
  const { lessons, unresolved } = parseOutline("Section 1: Start\n2 lectures • 25min\nPlay\n1. Demo\n05:20\n2. Next 1:02:03\nMissing");
  assert.deepEqual(lessons.map(x => [x.title, x.chapter, x.seconds]), [["1. Demo", "Start", 320], ["2. Next", "Start", 3723]]);
  assert.deepEqual(unresolved, ["Missing"]);
  assert(validLessons(lessons));
  assert(!validLessons([{ ...lessons[0], seconds: 1.2 }]));
});

test("YouTube links in notes open only the matching video on YouTube", () => {
  const url = "https://www.youtube.com/watch?v=abc-DEF_123";
  assert.equal(youtubeLink(url + "&list=xyz"), url);
  assert.equal(youtubeLink("Intro https://youtu.be/abc-DEF_123?si=xyz"), url);
  assert.equal(youtubeLink("https://youtube.com/shorts/abc-DEF_123"), url);
  assert.equal(youtubeLink("https://youtube.com.example.org/watch?v=abc-DEF_123"), null);
  assert.equal(youtubeLink(""), null);
  assert(!validLessons([{ title: "Intro", seconds: 1, chapter: "", youtubeId: "bad&list=x" }]));
});

test("playlist keeps order across pages and reports unavailable positions", async t => {
  const id = "abcdefghijk";
  const pages = [{ items: [{ snippet: { resourceId: { videoId: "missing" } } }, { snippet: { resourceId: { videoId: id } } }], nextPageToken: "next" },
    { items: [{ id, snippet: { title: "Intro" }, contentDetails: { duration: "PT5M20S" } }] },
    { items: [{ snippet: { resourceId: { videoId: "missing" } } }, { snippet: { resourceId: { videoId: id } } }] },
    { items: [{ id, snippet: { title: "Intro" }, contentDetails: { duration: "PT5M20S" } }] }];
  t.mock.method(globalThis, "fetch", async () => Response.json(pages.shift() ?? { items: [] }));
  const url = "https://www.youtube.com/playlist?list=abc";
  assert.deepEqual(await playlist(url, "test"), { lessons: Array(2).fill({ title: "Intro", seconds: 320, chapter: "", youtubeId: id }), skipped: [1, 3] });
  pages.push({ items: [{ snippet: { resourceId: { videoId: id } } }] }, { items: [] });
  await assert.rejects(playlist(url, "test"), /Invalid playlist/);
  await assert.rejects(playlist("https://example.com/?list=abc", "test"));
});

test("Udemy summary and untimed exercises do not block timed lessons", () => {
  const input = `29 phần • 398 bài giảng • 30 giờ 57 phút tổng thời lượng
Giới thiệu
3:04
Quiz ôn tập
Câu hỏi ôn tập chương
Assignment-1 Đề bài.
2:05
Assignment 1 - Container Architecture
Đề bài Final Assignment 2
Quiz ôn tập đề mẫu SAA
Bonus khoá học.
0:28`;
  const result = parseOutline(input);
  assert.deepEqual(result.unresolved, []);
  assert.equal(result.skipped.length, 5);
  assert.deepEqual(result.lessons.map(l => l.seconds), [184, 125, 28]);
});

test("Udemy keeps video order and seconds, omits articles and ignores coupon parameters", async t => {
  const video = { type: "VIDEO_LECTURE", title: "Start", durationInSeconds: 71 };
  const section = { title: "Intro", lectureCount: 2, items: [video, { type: "ARTICLE_LECTURE" }, { type: "QUIZ" }] };
  const url = "https://www.udemy.com/course/demo/";
  t.mock.method(globalThis, "fetch", async (endpoint: string) => {
    assert.equal(endpoint, url);
    const data = JSON.stringify({ curriculum: { sections: [section], contentCounts: {} } });
    return new Response([data.slice(0, 20), data.slice(20)].map(part =>
      `<script>self.__next_f.push(${JSON.stringify([1, part])})</script>`).join(""));
  });
  assert.deepEqual(await udemyVideos(url + "?couponCode=demo"), [{ title: "Start", seconds: 71, chapter: "Intro" }]);
  section.lectureCount++;
  await assert.rejects(udemyVideos(url), /Incomplete chapter/);
  await assert.rejects(udemyVideos("https://example.com/course/demo/"), /Invalid course URL/);
});

test("Udemy follows only public course redirects and reports blocked pages", async t => {
  const url = "https://www.udemy.com/course/example/";
  const urls: string[] = [];
  let location = "/course/updated/";
  t.mock.method(globalThis, "fetch", async (address: string) => {
    urls.push(address);
    return address === url ? new Response(null, { status: 301, headers: { location } }) : new Response(null, { status: 403 });
  });
  await assert.rejects(udemyVideos(url), { code: "udemyFetch" });
  location = "https://example.org/course/test/";
  await assert.rejects(udemyVideos(url), { code: "udemyUrl" });
  assert.deepEqual(urls, [url, "https://www.udemy.com/course/updated/", url]);
});

test("Udemy fallback matches only the requested course and expires", async t => {
  const { coursePreview } = await import("./course-preview.ts");
  const { defaultStorage } = await import("./storage.ts");
  const saved = new Map<string, string>();
  const url = "https://www.udemy.com/course/demo/";
  const lessons = [{ title: "Start", chapter: "Intro", seconds: 71 }];
  const storage = {
    ...defaultStorage, isConfigured: () => true,
    signUpload: async ({ key }: { key: string }) => ({ url: key, method: "PUT" as const, headers: {} }),
    getObjectBytes: async (key: string) => saved.has(key) ? new TextEncoder().encode(saved.get(key)) : null,
  };
  t.mock.method(globalThis, "fetch", async (address: string, options: RequestInit) => {
    if (options.method === "PUT") {
      saved.set(address, String(options.body));
      return new Response();
    }
    if (saved.size) return new Response(null, { status: 403 });
    const section = { title: "Intro", lectureCount: 1, items: [{ type: "VIDEO_LECTURE", title: "Start", durationInSeconds: 71 }] };
    const data = JSON.stringify({ curriculum: { sections: [section], contentCounts: {} } });
    return new Response(`<script>self.__next_f.push(${JSON.stringify([1, data])})</script>`);
  });
  assert.deepEqual(await coursePreview(url + "?couponCode=example", storage), { lessons, cached: false });
  assert.deepEqual(await coursePreview(url, storage), { lessons, cached: true });
  await assert.rejects(coursePreview(url.replace("demo", "other"), storage), { code: "udemyFetch" });
  const later = Date.now() + 8 * 86400000;
  t.mock.method(Date, "now", () => later);
  await assert.rejects(coursePreview(url, storage), { code: "udemyFetch" });
});

test("a YouTube timeline becomes lessons, with episodes as chapters", () => {
  const link = (t: string, title: string) => `[${t}](https://www.youtube.com/watch?v=demo&list=abc&index=14&t=24s&pp=0gcJ%3D) ${title}`;
  const text = [link("0:00", "Episode 1: Start"), "", link("0:24", "Append-only & more"), "My links:", "1:01:27 - Episode 2: Next", "19:42:46 What we did"].join("\n");
  const { lessons, issue } = parseTimeline(text, "19:50:00");
  assert.equal(issue, "");
  assert(validLessons(lessons));
  assert.deepEqual(lessons.map(x => [x.title, x.chapter, x.seconds]), [
    ["Episode 1: Start", "Episode 1: Start", 24], ["Append-only & more", "Episode 1: Start", 3663],
    ["Episode 2: Next", "Episode 2: Next", 67279], ["What we did", "Episode 2: Next", 434],
  ]);
  // Without lessons between them, episodes are the lessons.
  assert.deepEqual(parseTimeline("0:00 Part 1\n5:00 Part 2", "10:00").lessons.map(x => x.chapter), ["", ""]);
  assert.equal(parseTimeline("no timestamps", "10:00").issue, "empty");
  assert.deepEqual(parseTimeline("5:00 A\n5:00 B", "10:00"), { lessons: [], issue: "order", title: "B" });
  for (const total of ["", "abc", "5:00"]) assert.equal(parseTimeline("0:00 A\n5:00 B", total).issue, "total");
});
