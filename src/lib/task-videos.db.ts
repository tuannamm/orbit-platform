import assert from "node:assert/strict";
import { after, test } from "node:test";
import { tasks, user } from "../db/schema.ts";
import { createIsolatedTestDatabase } from "./test-db.ts";

const isolated = await createIsolatedTestDatabase("task_videos");
process.env.DATABASE_URL = isolated.databaseUrl;
const { db } = await import("../db/index.ts");
const { editVideos } = await import("./task-videos.ts");
after(async () => {
  await db.$client.end();
  await isolated.drop();
});

test("video order and progress are independent of estimates, completion and other accounts", async t => {
  await db.insert(user).values({ id: "a", name: "A", email: "a@example.test" });
  const [task] = await db.insert(tasks).values({ userId: "a", title: "Study", durationMinutes: 30 }).returning();
  const first = "abc-DEF_123", second = "12345678901";
  const add = { kind: "add", text: `https://youtu.be/${first} https://youtube.com/watch?v=${second} https://youtube.com/shorts/${first}` } as const;
  const api = t.mock.method(globalThis, "fetch", async () => Response.json({ items: [second, first].map(id =>
    ({ id, snippet: { title: id }, contentDetails: { duration: "PT1M20S" } })) }));
  assert.equal(await editVideos("b", task.id, add, "key"), "failed");
  assert.equal(await editVideos("a", task.id, add), "missingKey");
  assert.equal(await editVideos("a", task.id, { kind: "add", text: "bad" }, "key"), "invalid");
  const videos = await editVideos("a", task.id, add, "key");
  assert(Array.isArray(videos));
  assert.deepEqual(videos.map(v => v.id), [first, second]);
  assert.equal(videos[0].seconds, 80);
  assert.equal(await editVideos("a", task.id, add, "key"), "duplicate");
  assert.equal(api.mock.callCount(), 1);
  assert.equal(await editVideos("a", task.id, { kind: "move", id: second, over: "missing" }), "failed");
  await editVideos("a", task.id, { kind: "move", id: second, over: first });
  await Promise.all([first, second].map(id => editVideos("a", task.id, { kind: "done", id, done: true })));
  const [updated] = await db.select().from(tasks);
  assert.equal(updated.completedAt, null);
  assert.equal(updated.durationMinutes, 30);
  assert.deepEqual(updated.videos.map(v => [v.id, v.done]), [[second, true], [first, true]]);
  assert.equal(await editVideos("b", task.id, { kind: "remove", id: first }), "failed");
  assert.deepEqual(await editVideos("a", task.id, { kind: "remove", id: first }), [updated.videos[0]]);
});

test("new task saves all linked videos together or keeps the draft unsaved", async t => {
  const { createActions } = await import("./day.ts");
  await db.insert(user).values({ id: "new", name: "New", email: "new@example.test" });
  const { addTask } = createActions({ getUser: async () => ({ id: "new" }), revalidate() {} });
  const previous = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = "test";
  t.after(() => {
    if (previous === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = previous;
  });
  const ids = ["abc-DEF_123", "12345678901"];
  const links = ids.map(id => "https://youtu.be/" + id);
  const form = new FormData();
  const id = crypto.randomUUID();
  form.set("id", id);
  form.set("title", "Learn Go");
  form.set("durationMinutes", "30");
  const api = t.mock.method(globalThis, "fetch", async () => Response.json({ items: ids.map(id =>
    ({ id, snippet: { title: id }, contentDetails: { duration: "PT2M" } })) }));
  const tooMany = Array.from({ length: 51 }, (_, i) => "https://youtu.be/" + String(i).padStart(11, "0")).join(" ");
  for (const bad of ["invalid", "https://youtu.be/00000000000", tooMany]) {
    form.set("videoLinks", links[0] + " " + bad);
    assert.equal((await addTask(form)).ok, false);
  }
  assert.equal(api.mock.callCount(), 1);
  assert(!(await db.select().from(tasks)).some(row => row.id === id));
  form.set("videoLinks", [...links, links[0]].join("\n"));
  assert((await addTask(form)).ok);
  const saved = (await db.select().from(tasks)).find(row => row.id === id);
  assert.equal(saved?.durationMinutes, 30);
  assert.deepEqual(saved?.videos.map(v => v.id), ids);
});
