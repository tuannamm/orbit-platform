"use client";

import { useRef, useState } from "react";
import { applyEndTime } from "@/lib/end-time";
import { useMessages } from "@/lib/i18n/provider";
import { formatMinutesOfDay, timeToMinutes } from "@/lib/schedule";

export function EndTimeField({ start, minutes, fixed, disabled, onStart, onMinutes }: {
  start: string;
  minutes: number;
  fixed: boolean;
  disabled: boolean;
  onStart: (time: string) => void;
  onMinutes: (minutes: number) => void;
}) {
  const m = useMessages();
  const [typed, setTyped] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  // Typing sends partial times and repeated focus events, so measure everything from the values before the edit.
  const base = useRef<{ start: string; minutes: number } | null>(null);
  const end = start && minutes > 0 ? formatMinutesOfDay(timeToMinutes(start) + minutes) : null;
  return <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-ink">
    {m.editor.endTime}{end && end.dayOffset > 0 ? ` ${m.editor.endNextDay}` : ""}
    <input className="field font-normal" type="time" value={typed ?? end?.time ?? ""} disabled={disabled}
      onFocus={() => { base.current ??= { start, minutes }; }}
      onBlur={() => { base.current = null; setTyped(null); }}
      onChange={event => {
        const value = event.target.value;
        setTyped(value);
        setHint("");
        if (!value) return;
        const from = base.current ?? { start, minutes };
        const next = applyEndTime(value, from.start, from.minutes, fixed);
        if (!next) setHint(from.start ? m.editor.endInvalid : m.editor.endNeedsDuration);
        else if ("startTime" in next) onStart(next.startTime);
        else {
          onMinutes(next.minutes);
          if (next.rounded) setHint(m.editor.endRounded);
        }
      }} />
    {hint && <span role="status" className="text-xs font-normal leading-tight text-muted">{hint}</span>}
  </label>;
}
