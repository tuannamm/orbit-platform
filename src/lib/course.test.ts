import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, parseOutline, validLessons, videoSeconds } from "./course.ts";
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

test("playlist keeps order across pages and reports unavailable positions", async t => {
  const id = "abcdefghijk";
  const pages = [{ items: [{ snippet: { resourceId: { videoId: "missing" } } }, { snippet: { resourceId: { videoId: id } } }], nextPageToken: "next" },
    { items: [{ id, snippet: { title: "Intro" }, contentDetails: { duration: "PT5M20S" } }] },
    { items: [{ snippet: { resourceId: { videoId: "missing" } } }, { snippet: { resourceId: { videoId: id } } }] },
    { items: [{ id, snippet: { title: "Intro" }, contentDetails: { duration: "PT5M20S" } }] }];
  t.mock.method(globalThis, "fetch", async () => Response.json(pages.shift() ?? { items: [] }));
  const url = "https://www.youtube.com/playlist?list=abc";
  assert.deepEqual(await playlist(url, "test"), { lessons: Array(2).fill({ title: "Intro", seconds: 320, chapter: "" }), skipped: [1, 3] });
  pages.push({ items: [{ snippet: { resourceId: { videoId: id } } }] }, { items: [] });
  await assert.rejects(playlist(url, "test"), /Invalid playlist/);
  await assert.rejects(playlist("https://example.com/?list=abc", "test"));
});
