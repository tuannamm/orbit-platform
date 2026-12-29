"use server";

import { getUser } from "@/lib/session";
import { fetchBookmark } from "@/lib/bookmark";

export async function previewBookmark(url: string) {
  if (!await getUser()) return null;
  try {
    return await fetchBookmark(url);
  } catch {
    return null;
  }
}
