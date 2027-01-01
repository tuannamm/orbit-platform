"use client";

import { useRef, useState, useTransition } from "react";
import { useMessages } from "@/lib/i18n/provider";
import type { DataApp } from "@/lib/clear-app-data";
import { useUndo } from "@/components/undo-toast";
import { clearApplication } from "./actions";

export function AppDataControls({ userId, samples }: { userId: string; samples: Record<DataApp, boolean> }) {
  const m = useMessages();
  const { notify } = useUndo();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<{ app: DataApp; sample: boolean }>({ app: "Habits", sample: false });
  const { app, sample } = choice;
  const hints = {
    Habits: sample ? m.habitStats.sampleHint : m.habitStats.allHint,
    Journal: sample ? m.journal.confirmSamples : m.clearData.journal,
    Notes: sample ? m.notes.confirmSamples : m.clearData.notes,
    Lingo: m.lingo.clearHint,
  };

  function open(app: DataApp, sample: boolean) {
    setChoice({ app, sample });
    setFailed(false);
    dialog.current?.showModal();
  }

  function confirm() {
    start(async () => {
      const result = await clearApplication(userId, app, sample ? "sample" : "all").catch(() => null);
      if (!result) return setFailed(true);
      if (result.timers.length) {
        try {
          const ids = new Set(result.timers);
          for (const key of Object.keys(localStorage)) {
            if (key.startsWith("orbit:timer:") && ids.has(key.split(":")[2])) localStorage.removeItem(key);
          }
        } catch { /* Storage may be disabled. */ }
      }
      dialog.current?.close();
      notify(result.remaining ? m.preferences.cleanup : m.clearData.cleared(app));
    });
  }

  return <>
    {(["Habits", "Journal", "Notes", "Lingo"] as const).map(name => (
      <div key={name} className="flex flex-wrap items-center gap-x-3 px-3 py-1 text-sm">
        <span className="mr-auto font-medium">Orbit {name}</span>
        {name === "Lingo" && <a href="/api/export?app=lingo" download className="flex min-h-11 items-center text-accent">{m.lingo.download}</a>}
        {samples[name] && <button className="min-h-11 cursor-pointer text-muted" disabled={pending}
          onClick={() => open(name, true)}>{m.habitStats.removeSample}</button>}
        <button className="min-h-11 cursor-pointer text-danger" disabled={pending}
          aria-label={m.clearData.appTitle(name)} onClick={() => open(name, false)}>{m.swipeRow.delete}</button>
      </div>
    ))}
    <dialog ref={dialog} aria-labelledby="app-clear-title" aria-describedby="app-clear-hint"
      onCancel={e => { if (pending) e.preventDefault(); }}
      className="m-auto w-[min(94vw,28rem)] space-y-3 rounded-2xl border border-line bg-surface p-4 text-ink backdrop:bg-black/50">
      <h2 id="app-clear-title" className="font-semibold">{sample ? m.habitStats.removeSample + " · " + app : m.clearData.appTitle(app)}</h2>
      <p id="app-clear-hint" className="text-sm">{hints[app]}</p>
      <p className="text-sm font-semibold">{m.clearData.irreversible}</p>
      {failed && <p role="alert" className="text-sm text-danger">{m.errors.clearDataFailed}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="button flex-1" disabled={pending} onClick={() => dialog.current?.close()}>{m.clearData.cancel}</button>
        <button className="button button-danger flex-1" disabled={pending} onClick={confirm}>
          {pending ? m.clearData.deleting : sample ? m.habitStats.removeSample : m.swipeRow.delete}
        </button>
      </div>
    </dialog>
  </>;
}
