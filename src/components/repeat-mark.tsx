"use client";

import { useMessages } from "@/lib/i18n/provider";

export function RepeatMark({ className }: { className?: string }) {
  const m = useMessages();
  return (
    <svg
      role="img"
      aria-label={m.series.repeatsWeekly}
      className={className ?? "size-3.5 shrink-0 text-muted"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title>{m.series.repeatsWeekly}</title>
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </svg>
  );
}
