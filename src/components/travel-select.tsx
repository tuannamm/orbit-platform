"use client";

import { formatDuration } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { travelOptions } from "@/lib/ui-dates";

export function TravelSelect({ value, stored = "0", onChange }: { value: string; stored?: string; onChange: (value: string) => void }) {
  const m = useMessages();
  const locale = useLocale();
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
      {m.eventForm.travelTime}
      <select className="field min-w-0 truncate font-normal" name="travelMinutes" value={String(Number(value))} onChange={(event) => onChange(event.target.value)}>
        {travelOptions(stored, value).map((minutes) => (
          <option key={minutes} value={minutes}>{minutes === 0 ? m.eventForm.noTravel : formatDuration(minutes, locale)}</option>
        ))}
      </select>
    </label>
  );
}
