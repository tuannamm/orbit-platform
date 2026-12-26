"use client";

import type { DayData } from "@/lib/schedule";
import { dayTabContents } from "@/lib/day-tabs";
import { formatDuration, formatScheduledDuration } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";

function DurationValue({ value }: { value: string }) {
  const parts = value.match(/\d+(?:[.,]\d+)?|\D+/g);
  if (!parts || parts.length <= 1) return value;
  return parts.map((part, i) =>
    /^\d/.test(part)
      ? <span key={i}>{part}</span>
      : <span key={i} className="text-xs font-normal">{part}</span>,
  );
}

export function DayStats({ data }: { data: DayData }) {
  const locale = useLocale();
  const m = useMessages();
  const contents = dayTabContents(data);
  const scheduled = formatScheduledDuration(data.totals.durationMinutes + data.totals.travelMinutes, locale);
  const travel = formatDuration(data.totals.travelMinutes, locale);
  const figures = [
    { content: <DurationValue value={scheduled} />, label: m.dayTabs.scheduled },
    { content: <DurationValue value={travel} />, label: m.dayTabs.travel },
    { content: `${contents.done.length}/${contents.all}`, label: m.dayTabs.completed },
  ];
  return <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.85fr)] divide-x divide-line overflow-hidden rounded-xl border border-line bg-surface" data-day-stats="">
    {figures.map(({ content, label }) => <div key={label} className="flex min-w-0 flex-col justify-between px-2 py-2 min-[390px]:px-3"><strong className="block whitespace-nowrap text-base font-semibold leading-tight tabular-nums min-[390px]:text-lg">{content}</strong><span className="mt-0.5 text-xs text-muted">{label}</span></div>)}
  </div>;
}
