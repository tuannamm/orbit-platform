import { and, eq, isNull } from "drizzle-orm";
import { accountWrite, db } from "../db/index.ts";
import { tasks, type TaskVideo } from "../db/schema.ts";
import { youtubeIds } from "./course.ts";
import { parseTaskId } from "./tasks.ts";
import { videoDetails } from "./youtube.ts";

export type VideoChange = { kind: "add"; text: string } | { kind: "move"; id: string; over: string } | { kind: "remove"; id: string } |
  { kind: "done"; id: string; done: boolean };

export async function editVideos(userId: string, taskId: string, change: VideoChange, key?: string) {
  const own = and(eq(tasks.userId, userId), eq(tasks.id, parseTaskId(taskId)), isNull(tasks.deletedAt), isNull(tasks.videoSeconds));
  const additions: TaskVideo[] = [];
  if (change.kind === "add") {
    if (typeof change.text !== "string" || change.text.length > 32000) return "invalid";
    const [task] = await db.select({ videos: tasks.videos }).from(tasks).where(own);
    if (!task) return "failed";
    const ids = youtubeIds(change.text);
    if (!ids.length) return "invalid";
    const fresh = ids.filter(id => !task.videos.some(v => v.id === id));
    if (!fresh.length) return "duplicate";
    if (task.videos.length + fresh.length > 50) return "limit";
    if (!key) return "missingKey";
    for (const video of await videoDetails(fresh, key)) {
      if (!video) return "unavailable";
      additions.push({ id: video.youtubeId, title: video.title, seconds: video.seconds, done: false });
    }
  }
  return accountWrite(userId, async tx => {
    const [task] = await tx.select({ videos: tasks.videos }).from(tasks).where(own).for("update");
    if (!task) return "failed" as const;
    const videos = task.videos;
    if (change.kind === "add") {
      videos.push(...additions.filter(row => !videos.some(v => v.id === row.id)));
      if (videos.length > 50) return "limit" as const;
    } else {
      const i = videos.findIndex(v => v.id === change.id);
      if (i < 0) return "failed" as const;
      if (change.kind === "done" && typeof change.done === "boolean") videos[i].done = change.done;
      else if (change.kind === "remove") videos.splice(i, 1);
      else if (change.kind === "move") {
        const to = videos.findIndex(v => v.id === change.over);
        if (to < 0) return "failed" as const;
        videos.splice(to, 0, videos.splice(i, 1)[0]);
      } else return "failed" as const;
    }
    await tx.update(tasks).set({ videos }).where(own);
    return videos;
  });
}
