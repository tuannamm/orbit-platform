"use client";

import { useRef } from "react";
import type { TimedItem } from "@/lib/schedule";
import { uniqueOverlaps } from "@/lib/overlaps";
import { revealInColumn } from "@/lib/scroll-column";
import { formatDuration } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";

export function OverlapWarning({ timed }: { timed: TimedItem[] }) {
  const m = useMessages();
  const locale = useLocale();
  const root = useRef<HTMLDivElement>(null);
  const overlaps = uniqueOverlaps(timed);
  if (!overlaps.length) return null;
  return <div ref={root} role="alert" className="overlap-warning rounded-xl border border-warn-line bg-warn-bg px-3 py-2 text-warn-ink min-[960px]:px-2.5 min-[960px]:py-1">
    <h3 className="text-sm font-semibold min-[960px]:leading-snug">{m.overlapWarning.title}<span className="sr-only">. {m.overlapWarning.travelIncluded}</span></h3>
    <ul>
      {overlaps.slice(0, 3).map(overlap => {
        // Keep the short partner visible before truncating a long title.
        const titles = overlap.a.length <= overlap.b.length ? `${overlap.a} · ${overlap.b}` : `${overlap.b} · ${overlap.a}`;
        return <li key={overlap.key}>
        <button type="button" className="flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded text-left text-xs hover:underline focus-visible:outline-2 focus-visible:outline-accent min-[960px]:min-h-5 min-[960px]:leading-tight"
          aria-label={`${overlap.start}–${overlap.end}. ${titles}. ${formatDuration(overlap.minutes, locale)}. ${m.overlapWarning.travelIncluded}`}
          onClick={() => {
            const scope = root.current?.closest("[data-day-agenda], [data-review-planning]");
            const target = Array.from(scope?.querySelectorAll<HTMLElement>("[data-timed-item]") ?? []).find(row => row.dataset.timedItem === overlap.target);
            if (!target) return;
            const row = target.closest<HTMLElement>("li") ?? target;
            revealInColumn(row, true);
            row.tabIndex = row.tabIndex < 0 ? -1 : row.tabIndex;
            row.focus({ preventScroll: true });
            row.animate({ outline: ["2px solid var(--accent)", "2px solid var(--accent)"], outlineOffset: ["-2px", "-2px"] }, { duration: 1500 });
          }}>
          <span aria-hidden="true" className="shrink-0 tabular-nums">{overlap.start}–{overlap.end}</span>
          <span aria-hidden="true" className="min-w-0 truncate">{titles}</span>
        </button>
      </li>;
      })}
    </ul>
    {overlaps.length > 3 && <p className="text-xs" aria-label={m.overlapWarning.more(overlaps.length - 3)}>+{overlaps.length - 3}</p>}
  </div>;
}
