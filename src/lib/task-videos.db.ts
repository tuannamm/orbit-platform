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
