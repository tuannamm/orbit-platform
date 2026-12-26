"use client";

import type { DayData } from "@/lib/schedule";
import { dayTabContents } from "@/lib/day-tabs";
import { formatDuration, formatScheduledDuration } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";

export function DayStats({ data }: { data: DayData }) {
  const locale = useLocale();
  const m = useMessages();
  const contents = dayTabContents(data);
  const figures = [
    [formatScheduledDuration(data.totals.durationMinutes + data.totals.travelMinutes, locale), m.dayTabs.scheduled],
    [formatDuration(data.totals.travelMinutes, locale), m.dayTabs.travel],
    [`${contents.done.length}/${contents.all}`, m.dayTabs.completed],
  ];
  return <div className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-xl border border-line bg-surface" data-day-stats="">
    {figures.map(([value, label]) => <div key={label} className="min-w-0 px-2 py-2 min-[390px]:px-3"><strong className="block text-lg font-semibold tabular-nums">{value}</strong><span className="text-xs text-muted">{label}</span></div>)}
  </div>;
}
