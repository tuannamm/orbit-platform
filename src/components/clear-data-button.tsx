"use client";

import { useEffect, useRef, useState } from "react";
import { clearAllData, clearDataCounts } from "@/app/(app)/settings/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { clearReviewDecisions } from "@/components/review-storage";
import { useUndo } from "@/components/undo-toast";
import { useMessages } from "@/lib/i18n/provider";
import { callTaskAction } from "@/lib/tasks";

export function ClearDataButton({ userId }: { userId: string }) {
  const m = useMessages();
  const { notify } = useUndo();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const inFlight = useRef(false);
  const [counts, setCounts] = useState<{ tasks: number; appointments: number; projects: number } | null>(null);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("cleared") !== "1") return;
    url.searchParams.delete("cleared");
    window.history.replaceState(window.history.state, "", url);
    notify(m.clearData.success);
  }, [m, notify]);

  function close() {
    if (inFlight.current) return;
    request.current++;
    dialog.current?.close();
    trigger.current?.focus();
  }

  async function open() {
    const current = ++request.current;
    setCounts(null);
    setError(null);
    dialog.current?.showModal();
    cancel.current?.focus();
    const result = await callTaskAction(clearDataCounts, "load");
    if (current !== request.current) return;
    if (result.ok) setCounts(result.data);
    else setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
  }

  async function confirm() {
    if (inFlight.current || !counts) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    const result = await callTaskAction(clearAllData, "clearDataFailed");
    if (!result.ok) {
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      inFlight.current = false;
      setPending(false);
      return;
    }
    clearReviewDecisions(userId);
    // A full reload drops every editor, quick-add draft, and undo callback together.
    const url = new URL(window.location.href);
    url.searchParams.set("cleared", "1");
    window.history.replaceState(window.history.state, "", url);
    window.location.reload();
  }

  return <div>
    <button ref={trigger} type="button" className="min-h-11 cursor-pointer text-danger" aria-label={m.clearData.title} onClick={open}>{m.swipeRow.delete}</button>
    <dialog ref={dialog} aria-labelledby="clear-data-title" aria-describedby="clear-data-description" onCancel={event => { event.preventDefault(); close(); }} className="m-auto max-h-[90dvh] w-[min(95vw,720px)] overflow-y-auto rounded-xl border border-line bg-surface p-4 text-ink backdrop:bg-black/50">
      <h2 id="clear-data-title" className="text-lg font-semibold">{m.clearData.title}</h2>
      <div id="clear-data-description" className="mt-3 space-y-2 text-sm">
        <p aria-live="polite">{counts ? m.projectLinks.clearCounts(counts.tasks, counts.appointments, counts.projects) : error ? m.clearData.countsUnavailable : m.clearData.loading}</p>
        <p>{m.clearData.categoriesKept}</p>
        <p className="font-semibold">{m.clearData.irreversible}</p>
        <p>{m.clearData.backupHint}</p>
      </div>
      {error && <ActionAlert error={error} className="mt-3" />}
      <div className="mt-4 flex flex-wrap gap-2">
        <button ref={cancel} type="button" className="button button-quiet" disabled={pending} onClick={close}>{m.clearData.cancel}</button>
        <button type="button" className="button button-quiet text-danger" disabled={pending || !counts} onClick={confirm}>{pending ? m.clearData.deleting : m.clearData.confirm}</button>
      </div>
    </dialog>
  </div>;
}
