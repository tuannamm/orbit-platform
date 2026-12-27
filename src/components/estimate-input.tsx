"use client";

import { useId, useState, type Ref } from "react";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { estimateNeighbors, estimateText, parseEstimateHours } from "@/lib/estimate-input";

export type EstimateErrorKey =
  | "estimateRequired"
  | "estimateInvalid"
  | "estimateRange"
  | "estimateStep";

export function isEstimateErrorKey(key: string): key is EstimateErrorKey {
  return (
    key === "estimateRequired" ||
    key === "estimateInvalid" ||
    key === "estimateRange" ||
    key === "estimateStep"
  );
}

export function EstimateInput({ optional = false, video = false, value, onChange, disabled = false, compact = false, error = null, inputRef, labelClassName }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  video?: boolean;
  optional?: boolean;
  compact?: boolean;
  error?: string | null;
  inputRef?: Ref<HTMLInputElement>;
  labelClassName?: string;
}) {
  const m = useMessages();
  const locale = useLocale();
  const id = useId();
  const [editing, setEditing] = useState<{ value: string; text: string } | null>(null);
  if (video) return <label className={compact ? "w-28 shrink-0" : "flex min-w-0 flex-col gap-1 text-sm font-semibold"}>
    <span className={compact ? "sr-only" : ""}>{m.projects.videoTime}</span>
    <input className="field min-w-0 font-normal" ref={inputRef} value={value} disabled={disabled}
      placeholder="mm:ss" maxLength={8} onChange={event => onChange(event.target.value)} />
  </label>;
  const text = editing?.value === value ? editing.text : estimateText(value, locale);
  const invalid = !(optional && text === "") && parseEstimateHours(text) === null;
  const message = invalid && (editing || error) ? m.estimate.nearest(estimateNeighbors(text).map(hours => new Intl.NumberFormat(locale).format(hours)).join(" / ")) : error;
  return <div className={`flex min-w-0 flex-col gap-1 ${compact ? "w-[5.5rem] shrink-0" : ""}`}>
    {!compact && <label htmlFor={id} className={labelClassName ?? "text-sm font-semibold text-ink"}>{m.estimate.label}</label>}
    <div className="relative">
      <input id={id} ref={inputRef} type="text" inputMode="decimal" autoComplete="off" aria-label={compact ? m.estimate.label : undefined} disabled={disabled}
        aria-invalid={message ? true : undefined} aria-describedby={message ? `${id}-error` : undefined}
        className={`field min-w-0 ${compact ? "pl-2" : ""} pr-9 font-normal ${message ? "border-danger" : ""}`} value={text}
        onFocus={event => { if (compact) event.currentTarget.select(); }}
        onChange={event => {
          const raw = event.target.value;
          const minutes = parseEstimateHours(raw);
          const next = optional && raw === "" ? "" : minutes === null ? `hours:${raw}` : String(minutes);
          setEditing({ value: next, text: raw });
          onChange(next);
        }}
        onBlur={() => { if (!invalid) setEditing(null); }} />
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs font-normal text-muted">{m.estimate.unit}</span>
    </div>
    <input type="hidden" name="durationMinutes" value={value} />
    {message && <p id={`${id}-error`} role="alert" className="text-xs font-normal leading-tight text-danger">{message}</p>}
  </div>;
}
