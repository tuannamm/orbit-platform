"use client";

import { useLocale, useMessages } from "@/lib/i18n/provider";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { localDate } from "@/lib/tasks";
import {
  addDaysIso,
  buildMonthGrid,
  monthKeyFromDate,
  nextMondayIso,
  parseIsoDate,
  shiftMonthKey,
} from "@/lib/ui-dates";

import { formatCompactDate, formatFullDateAria, formatMonthLabel } from "@/lib/i18n/format";

type LoadCountsFn = (month: string) => Promise<Record<string, number> | null>;

type DatePickerFieldProps = {
  id?: string;
  name?: string;
  label: string;
  title: string;
  value: string | null;
  today: string;
  min?: string;
  onChange: (next: string | null, previous: string | null) => void;
  allowClear?: boolean;
  loadCounts?: LoadCountsFn;
};

export function DatePickerField({
  id,
  name,
  label,
  title,
  value,
  today,
  min,
  onChange,
  allowClear = true,
  loadCounts,
}: DatePickerFieldProps) {
  const m = useMessages();
  const locale = useLocale();
  const autoId = useId();
  const fieldId = id ?? autoId;
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  const isSunday = Boolean(value && parseIsoDate(value).dayOfWeek === 0);

  return (
    <div className="date-field flex min-w-0 flex-col gap-1">
      <label htmlFor={fieldId} className="text-sm font-semibold text-ink">
        {label}
      </label>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <button
        ref={triggerRef}
        id={fieldId}
        type="button"
        aria-label={value ? `${label}: ${formatFullDateAria(value, today, undefined, undefined, locale)}` : m.datePicker.notSelectedLabel(label)}
        onClick={() => setOpen(true)}
        className="field flex flex-1 cursor-pointer items-center justify-between gap-[8px] px-[8px] text-left hover:bg-surface-2"
      >
        <span
          className={`min-w-0 break-words ${
            !value ? "font-normal text-quiet" : isSunday ? "font-semibold text-sunday" : "font-semibold text-ink"
          }`}
        >
          {value ? name === "plannedDate" && value === (localDate() || today) ? m.datePicker.today : name === "plannedDate" && value === addDaysIso(localDate() || today, 1) ? m.datePicker.tomorrow : formatCompactDate(value, locale, localDate() || today) : m.datePicker.notSelected}
        </span>
        <svg
          className="date-field-icon size-[16px] shrink-0 text-muted"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <line x1="8" y1="3" x2="8" y2="7" />
          <line x1="16" y1="3" x2="16" y2="7" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>
      {open && (
        <DatePickerDialog
          title={title}
          value={value}
          today={today}
          min={min}
          allowClear={allowClear}
          anchorRef={triggerRef}
          loadCounts={loadCounts}
          onSelect={(next) => {
            const prev = value;
            setOpen(false);
            onChange(next, prev);
            requestAnimationFrame(() => triggerRef.current?.focus());
          }}
          onClose={() => {
            setOpen(false);
            requestAnimationFrame(() => triggerRef.current?.focus());
          }}
        />
      )}
    </div>
  );
}

type DatePickerDialogProps = {
  title: string;
  value: string | null;
  today: string;
  min?: string;
  allowClear: boolean;
  anchorRef?: React.RefObject<HTMLElement | null>;
  loadCounts?: LoadCountsFn;
  onSelect: (next: string | null) => void;
  onClose: () => void;
};

export function DatePickerDialog({
  title,
  value,
  today,
  min,
  allowClear,
  anchorRef,
  loadCounts,
  onSelect,
  onClose,
}: DatePickerDialogProps) {
  const m = useMessages();
  const locale = useLocale();
  const titleId = useId();
  const monthLabelId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const [liveToday] = useState(() => localDate() || today);
  const initialIso =
    value && (!min || value >= min) ? value : (min ?? liveToday);
  const [monthKey, setMonthKey] = useState(() => monthKeyFromDate(initialIso));
  const [focusedIso, setFocusedIso] = useState(() => initialIso);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [countsState, setCountsState] = useState<"idle" | "error">("idle");
  const loadedMonthsRef = useRef<Set<string>>(new Set());

  const fetchCounts = useCallback(
    async (mk: string) => {
      if (!loadCounts || loadedMonthsRef.current.has(mk)) return;
      loadedMonthsRef.current.add(mk);
      try {
        const result = await loadCounts(mk);
        if (result) {
          setCounts((prev) => ({ ...prev, ...result }));
          setCountsState("idle");
        } else {
          loadedMonthsRef.current.delete(mk);
          setCountsState("error");
        }
      } catch {
        loadedMonthsRef.current.delete(mk);
        setCountsState("error");
      }
    },
    [loadCounts],
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void fetchCounts(monthKey);
    });
    return () => {
      active = false;
    };
  }, [monthKey, fetchCounts]);

  // Open native modal dialog & position popover on desktop after measuring actual height
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();

    function position() {
      if (!dialog) return;
      if (window.innerWidth < 960 || !anchorRef?.current) {
        dialog.style.left = "";
        dialog.style.top = "";
        return;
      }
      const rect = anchorRef.current.getBoundingClientRect();
      const dlgRect = dialog.getBoundingClientRect();
      const width = 380;
      const height = dlgRect.height || 600;
      const left = Math.min(Math.max(16, rect.left), window.innerWidth - width - 16);
      const top = Math.max(16, Math.min(rect.bottom + 8, window.innerHeight - height - 16));
      dialog.style.left = `${left}px`;
      dialog.style.top = `${top}px`;
    }

    position();
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      if (dialog.open) dialog.close();
    };
  }, [anchorRef]);

  function focusCell(iso: string) {
    requestAnimationFrame(() => {
      const btn = gridRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${iso}"]`);
      btn?.focus();
    });
  }

  useEffect(() => {
    focusCell(focusedIso);
  }, [focusedIso, monthKey]);

  function shiftMonth(delta: number) {
    const nextMonth = shiftMonthKey(monthKey, delta);
    const { day } = parseIsoDate(focusedIso);
    const [ny, nm] = nextMonth.split("-").map(Number);
    const maxDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    const nextIso = `${nextMonth}-${String(Math.min(day, maxDay)).padStart(2, "0")}`;
    setMonthKey(nextMonth);
    setFocusedIso(nextIso);
  }

  function handleGridKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    let nextIso: string | null = null;
    if (event.key === "ArrowLeft") nextIso = addDaysIso(focusedIso, -1);
    else if (event.key === "ArrowRight") nextIso = addDaysIso(focusedIso, 1);
    else if (event.key === "ArrowUp") nextIso = addDaysIso(focusedIso, -7);
    else if (event.key === "ArrowDown") nextIso = addDaysIso(focusedIso, 7);
    else if (event.key === "Home") {
      const { dayOfWeek } = parseIsoDate(focusedIso);
      nextIso = addDaysIso(focusedIso, -((dayOfWeek + 6) % 7));
    } else if (event.key === "End") {
      const { dayOfWeek } = parseIsoDate(focusedIso);
      nextIso = addDaysIso(focusedIso, 6 - ((dayOfWeek + 6) % 7));
    } else if (event.key === "PageUp") {
      event.preventDefault();
      shiftMonth(-1);
      return;
    } else if (event.key === "PageDown") {
      event.preventDefault();
      shiftMonth(1);
      return;
    }

    if (nextIso) {
      event.preventDefault();
      setFocusedIso(nextIso);
      setMonthKey(monthKeyFromDate(nextIso));
    }
  }

  const cells = buildMonthGrid(monthKey, liveToday);
  const quickChoices = [
    { label: m.datePicker.today, iso: liveToday },
    { label: m.datePicker.tomorrow, iso: addDaysIso(liveToday, 1) },
    { label: m.datePicker.nextMonday, iso: nextMondayIso(liveToday) },
    ...(allowClear ? [{ label: m.datePicker.clear, iso: null }] : []),
  ].filter((choice) => !min || choice.iso === null || choice.iso >= min);

  const countsUnavailable = !loadCounts || countsState === "error";

  return (
    <dialog
      ref={dialogRef}
      className="dp-dialog"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-bold text-ink">
            {title}
          </h2>
          <button type="button" className="button button-quiet px-3" onClick={onClose}>

            {m.datePicker.close}
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2">
          {quickChoices.map((choice) => (
            <button
              key={choice.label}
              type="button"
              onClick={() => onSelect(choice.iso)}
              className="flex min-h-12 cursor-pointer flex-col justify-center rounded border border-line bg-bg px-3 py-2 text-left transition-colors hover:border-accent hover:bg-surface-2"
            >
              <span className="text-sm font-semibold text-ink">{choice.label}</span>
              <span className="text-xs text-muted tabular-nums">
                {choice.iso ? formatCompactDate(choice.iso, locale, liveToday) : m.datePicker.noDate}
              </span>
            </button>
          ))}
        </div>

        <div className="mb-2 flex items-center justify-between gap-2">
          <button
            type="button"
            className="flex size-11 cursor-pointer items-center justify-center rounded border border-line bg-surface text-ink hover:bg-surface-2"
            aria-label={m.datePicker.previousMonth}
            onClick={() => shiftMonth(-1)}
          >
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <div id={monthLabelId} className="text-base font-bold text-ink tabular-nums">
            {formatMonthLabel(monthKey, locale)}
          </div>
          <button
            type="button"
            className="flex size-11 cursor-pointer items-center justify-center rounded border border-line bg-surface text-ink hover:bg-surface-2"
            aria-label={m.datePicker.nextMonth}
            onClick={() => shiftMonth(1)}
          >
            <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>

        <div className="mb-1 grid grid-cols-7 gap-0.5" aria-hidden="true">
          {m.dates.pickerWeekdays.map((wd, idx) => (
            <div
              key={wd}
              className={`py-1 text-center text-xs font-semibold ${
                idx === 6 ? "text-sunday" : "text-muted"
              }`}
            >
              {wd}
            </div>
          ))}
        </div>

        <div
          ref={gridRef}
          role="grid"
          aria-labelledby={monthLabelId}
          onKeyDown={handleGridKeyDown}
          className="grid grid-cols-7 grid-rows-[repeat(6,48px)] gap-0.5"
        >
          {cells.map((cell) => {
            const selected = value === cell.iso;
            const isDisabled = Boolean(min && cell.iso < min);
            const rawCount = counts[cell.iso];
            const showCount = !countsUnavailable && typeof rawCount === "number" && rawCount > 0;
            const colorClass = isDisabled
              ? "cursor-not-allowed text-quiet opacity-45 line-through"
              : selected
                ? "bg-accent font-bold text-on-accent"
                : !cell.inMonth
                  ? "text-quiet hover:bg-surface-2"
                  : cell.isSunday
                    ? "text-sunday hover:bg-surface-2"
                    : "text-ink hover:bg-surface-2";
            const baseAria = formatFullDateAria(cell.iso, liveToday, rawCount, countsUnavailable, locale);

            return (
              <button
                key={cell.iso}
                type="button"
                data-iso={cell.iso}
                tabIndex={cell.iso === focusedIso ? 0 : -1}
                aria-disabled={isDisabled || undefined}
                aria-pressed={isDisabled ? undefined : selected}
                aria-current={cell.isToday ? "date" : undefined}
                aria-label={isDisabled ? m.datePicker.unavailable(baseAria) : baseAria}
                onClick={() => {
                  if (!isDisabled) onSelect(cell.iso);
                }}
                className={`flex min-h-11 min-w-11 flex-col items-center justify-center rounded px-0.5 leading-none tabular-nums transition-colors ${
                  isDisabled ? "" : "cursor-pointer"
                } ${colorClass} ${
                  cell.isToday && !selected ? "border border-accent font-semibold" : "border border-transparent"
                }`}
              >
                <span className="text-sm font-semibold">{cell.day}</span>
                {showCount && (
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 text-[11px] font-medium leading-none ${
                      selected ? "text-on-accent" : "text-muted"
                    }`}
                  >
                    {rawCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-xs text-muted">
          {countsState === "error"
            ? m.datePicker.countsFailed
            : m.datePicker.help}
        </p>
      </div>
    </dialog>
  );
}
