import { type Lesson, validLessons } from "./course.ts";

export async function playlist(url: string, key: string) {
  const source = new URL(url);
  const list = source.searchParams.get("list");
  if (!/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(source.hostname) ||
    !list || !/^[\w-]{1,128}$/.test(list)) throw Error("Invalid playlist");
  const signal = AbortSignal.timeout(25000);
  const lessons: Lesson[] = [];
  const skipped: number[] = [];
  let pageToken = "";
  do {
    const page = await load(key, signal, "playlistItems", { part: "snippet", playlistId: list, maxResults: "50", fields: "nextPageToken,items(snippet(resourceId(videoId)))", ...(pageToken && { pageToken }) });
    const ids = page.items.map((item: { snippet: { resourceId: { videoId: string } } }) => item.snippet.resourceId.videoId);
    if (!ids.length || lessons.length + skipped.length + ids.length > 1000) throw Error("Invalid size");
    const rows = await videoDetails(ids, key, signal);
    for (const row of rows) {
      if (row) lessons.push(row);
      else skipped.push(lessons.length + skipped.length + 1);
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  if (!validLessons(lessons)) throw Error("Invalid playlist");
  return { lessons, skipped };
}

async function load(key: string, signal: AbortSignal, path: string, params: Record<string, string>) {
  const query = new URLSearchParams(params);
  const response = await fetch("https://www.googleapis.com/youtube/v3/" + path + "?" + query, { signal, cache: "no-store", headers: { "X-Goog-Api-Key": key } });
  if (!response.ok) throw Error("Playlist unavailable");
  return response.json();
}

export async function videoDetails(ids: string[], key: string, signal = AbortSignal.timeout(12000)) {
  const videos = await load(key, signal, "videos", { part: "contentDetails,snippet", fields: "items(id,snippet(title),contentDetails(duration))", id: ids.join(",") });
  return ids.map(youtubeId => {
    const video = videos.items.find((v: { id: string }) => v.id === youtubeId);
    const duration = video?.contentDetails?.duration?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
    const seconds = duration && Number(duration[1] || 0) * 3600 + Number(duration[2] || 0) * 60 + Number(duration[3] || 0);
    if (!seconds || !video.snippet?.title?.trim()) {
      return null;
    }
    return { title: String(video.snippet.title), seconds, chapter: "", youtubeId };
  });
}
