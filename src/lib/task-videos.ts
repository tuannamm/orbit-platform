import { and, eq, isNull } from "drizzle-orm";
import { accountWrite, db } from "../db/index.ts";
import { tasks, type TaskVideo } from "../db/schema.ts";
import { youtubeIds } from "./course.ts";
import { parseTaskId, ValidationError } from "./tasks.ts";
import { videoDetails } from "./youtube.ts";

export type VideoChange = { kind: "add"; text: string } | { kind: "move"; id: string; over: string } | { kind: "remove"; id: string } |
  { kind: "done"; id: string; done: boolean };

async function resolveVideos(text: string, key: string | undefined, existing: TaskVideo[]) {
  const additions: TaskVideo[] = [];
  const ids = youtubeIds(text);
  if (!ids.length) return "invalid";
  const fresh = ids.filter(id => !existing.some(v => v.id === id));
  if (!fresh.length) return "duplicate";
  if (existing.length + fresh.length > 50) return "limit";
  if (!key) return "missingKey";
  for (const video of await videoDetails(fresh, key)) {
    if (!video) return "unavailable";
    additions.push({ id: video.youtubeId, title: video.title, seconds: video.seconds, done: false });
  }
  return additions;
}

export async function initialVideos(value: FormDataEntryValue | null) {
  if (value === null || (typeof value === "string" && !value.trim())) return [];
  if (typeof value !== "string" || value.length > 32000 || value.trim().split(/\s+/).some(link => !youtubeIds(link).length)) {
    throw new ValidationError("invalidVideoLinks");
  }
  const result = await resolveVideos(value, process.env.YOUTUBE_API_KEY, []).catch(() => "unavailable" as const);
  if (result === "limit") throw new ValidationError("videoLimit");
  if (typeof result === "string") throw new ValidationError("videoLookupFailed");
  return result;
}

export async function editVideos(userId: string, taskId: string, change: VideoChange, key?: string) {
  const own = and(eq(tasks.userId, userId), eq(tasks.id, parseTaskId(taskId)), isNull(tasks.deletedAt), isNull(tasks.videoSeconds));
  let additions: TaskVideo[] = [];
  if (change.kind === "add") {
    if (typeof change.text !== "string" || change.text.length > 32000) return "invalid";
    const [task] = await db.select({ videos: tasks.videos }).from(tasks).where(own);
    if (!task) return "failed";
    const result = await resolveVideos(change.text, key, task.videos);
    if (typeof result === "string") return result;
    additions = result;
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
