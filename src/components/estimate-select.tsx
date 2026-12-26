"use client";

import { useId, type Ref } from "react";
import { formatHours } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { estimateOptions } from "@/lib/ui-dates";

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

export function EstimateSelect({
  value,
  stored = "",
  onChange,
  disabled = false,
  compact = false,
  error = null,
  selectRef,
  labelClassName,
}: {
  value: string;
  stored?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
  error?: string | null;
  selectRef?: Ref<HTMLSelectElement>;
  labelClassName?: string;
}) {
  const m = useMessages();
  const locale = useLocale();
  const id = useId();
  const errorId = useId();
  const options = estimateOptions(stored, value);
  const select = (
    <select
      id={compact ? undefined : id}
      ref={selectRef}
      name="durationMinutes"
      required
      disabled={disabled}
      aria-label={compact ? m.estimate.label : undefined}
      aria-invalid={error ? "true" : undefined}
      aria-describedby={error ? errorId : undefined}
      className={
        compact
          ? `field w-[4.75rem] shrink-0 px-1.5 font-normal sm:w-[5.25rem] sm:px-2${error ? " border-danger" : ""}`
          : `field min-w-0 px-2 font-normal${error ? " border-danger" : ""}`
      }
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {!value && (
        <option value="" disabled>
          {m.estimate.choose}
        </option>
      )}
      {options.map((minutes) => (
        <option key={minutes} value={String(minutes)}>
          {formatHours(minutes, locale, compact ? "compact" : "short")}
        </option>
      ))}
    </select>
  );

  if (compact) return select;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={labelClassName ?? "text-sm font-semibold text-ink"}>
        {m.estimate.label}
      </label>
      {select}
      {error && (
        <p id={errorId} role="alert" className="text-xs leading-tight text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
