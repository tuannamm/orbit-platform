"use client";

import { loadMonth } from "@/app/actions";

export async function loadMonthCountsClient(month: string): Promise<Record<string, number> | null> {
  try {
    const result = await loadMonth(month);
    if (!result.ok || !result.data) return null;
    return result.data;
  } catch {
    return null;
  }
}
