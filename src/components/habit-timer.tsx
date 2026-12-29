"use client";

import { useEffect, useState } from "react";
import { elapsedMs, readClock, type HabitClock } from "@/lib/habit-timer";
import { useMessages } from "@/lib/i18n/provider";

export function HabitTimer({ storageKey, minutes, manual, buttons, log }: {
  storageKey: string; minutes: number; manual: React.ReactNode; buttons: React.ReactNode; log: (minutes: number) => void;
}) {
  const { habitEntry: m, habitManager: labels } = useMessages();
  const [clock, setClock] = useState(() => readClock(storageKey));
  const [mode, setMode] = useState<"manual" | "stopwatch" | "countdown">(
    clock ? clock.limit === null ? "stopwatch" : "countdown" : "manual");
  const [now, setNow] = useState(Date.now);
  const elapsed = clock ? elapsedMs(clock, now) : 0;
  const done = clock && elapsed === clock.limit;
  const running = clock?.started != null && !done;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [running]);

  function update(next: HabitClock | null) {
    setNow(Date.now());
    setClock(next);
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch { /* Keep the timer usable in memory. */ }
  }

  const seconds = clock?.limit ? Math.ceil((clock.limit - elapsed) / 1000) : Math.floor(elapsed / 1000);
  const display = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
  return <>
    <div className="flex rounded-xl border border-line bg-surface p-1">
      {(["manual", "stopwatch", "countdown"] as const).map(key =>
        <button type="button" key={key} disabled={!!clock} aria-pressed={key === mode} onClick={() => setMode(key)}
          className="min-h-10 flex-1 rounded-lg text-xs text-muted aria-pressed:bg-surface-2 aria-pressed:font-semibold aria-pressed:text-accent">{m[key]}</button>)}
    </div>
    {mode === "manual" ? <>{manual}{buttons}</> : !clock ? <>
      {mode === "countdown" && manual}
      <button type="button" className="button button-primary w-full" disabled={mode === "countdown" && !(minutes >= 0.001 && minutes < 1e11)}
        onClick={() => update({ started: Date.now(), elapsed: 0, limit: mode === "countdown" ? Math.round(minutes * 60000) : null })}>{m.start}</button>
    </> : <>
      <div className="py-2 text-center">
        <div role="timer" className="text-4xl font-semibold tabular-nums">{display(seconds)}</div>
        <p role="status" className="mt-1 text-sm text-muted">{done ? m.finished : clock.limit ? m.logged + " · " + display(Math.floor(elapsed / 1000)) : m.stopwatch}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="button px-3" onClick={() => update(null)}>{m.reset}</button>
        {!done && <button type="button" className="button flex-1" onClick={() => update({ ...clock,
          elapsed: elapsedMs(clock, Date.now()), started: running ? null : Date.now() })}>{running ? labels.pause : labels.resume}</button>}
      </div>
      <button type="button" className="button button-primary w-full" disabled={elapsed < 60}
        onClick={() => log(Number((elapsedMs(clock, Date.now()) / 60000).toFixed(3)))}>{m.add}</button>
    </>}
  </>;
}
