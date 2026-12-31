"use client";

import { useMessages } from "@/lib/i18n/provider";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useUndo } from "@/components/undo-toast";
import { registerPush, testPush, begin } from "@/app/(app)/settings/actions";

export function Settings({ publicKey, retryRun }: { publicKey: string; retryRun?: string }) {
  const m = useMessages();
  const router = useRouter();
  const { notify } = useUndo();

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const install = useSyncExternalStore(
    () => () => {},
    () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches,
    () => false,
  );
  async function run(action: "test" | "start") {
    setBusy(true);
    setMessage("");
    try {
      const unsupported = m.settings.unsupported;
      if (!publicKey || !("Notification" in window) || !navigator.serviceWorker || !window.PushManager)
        return setMessage(unsupported);
      await navigator.serviceWorker.register("/sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      if (!pushManager) return setMessage(unsupported);
      const sub = await pushManager.getSubscription();
      if (!sub) return setMessage(m.settings.enableDeviceFirst);
      await registerPush(sub.toJSON());
      if (action === "test") {
        if (await testPush(sub.endpoint)) notify(m.settings.testSent);
        else setMessage(m.settings.testSendFailed);
      }
      if (action === "start") {
        if (await begin(sub.endpoint, retryRun)) notify(m.settings.testCreated);
        else setMessage(m.settings.testInProgress);
      }
      router.refresh();
    } catch {
      setMessage(m.settings.requestFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        {install ? (
          <div className="border-b border-line p-4 text-sm">
            {m.settings.safariHint}</div>
        ) : (
          <div className="flex flex-wrap gap-2 border-b border-line p-4">
            <button type="button" className="button" disabled={busy} onClick={() => run("test")}>
              {m.settings.sendTest}</button>
            <button type="button" className="button" disabled={busy} onClick={() => run("start")}>
              {retryRun ? m.settings.retryTest : m.settings.startTest}
            </button>
          </div>
        )}
        {(busy || message) && (
          <p role="status" className="border-b border-line px-4 py-3 text-sm text-muted">
            {busy ? m.settings.processing : message}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <button type="button" className="button button-quiet" onClick={() => router.refresh()}>
            {m.settings.refreshResults}</button>
        </div>
      </div>
    </div>
  );
}
