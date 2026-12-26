"use client";

import { useMessages } from "@/lib/i18n/provider";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useUndo } from "@/components/undo-toast";
import { useDraftStore } from "@/components/draft-store";
import { authClient } from "@/lib/auth-client";
import { registerPush, removePush, testPush, begin } from "@/app/(app)/settings/actions";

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

export function AccountSection({ email }: { email: string }) {
  const m = useMessages();
  const { clearAllDrafts } = useDraftStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  return (
    <section className="space-y-2" aria-labelledby="account-heading">
      <div className="bloc-heading-row">
        <h2 id="account-heading" className="bloc-heading">
          {m.settings.account}</h2>
      </div>
      <div className="rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="min-w-0 wrap-anywhere text-sm font-medium text-ink">{email}</p>
          <button
            type="button"
            className="button button-quiet shrink-0"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMessage("");
              try {
                const registration = await navigator.serviceWorker?.getRegistration("/");
                const sub = await registration?.pushManager?.getSubscription();
                if (sub) {
                  await removePush(sub.endpoint);
                  await sub.unsubscribe();
                }
                const result = await authClient.signOut();
                if (result.error) throw Error();
                clearAllDrafts();
                // Render the anonymous layout with the account's locale cookie.
                window.location.replace(new URL("/login", window.location.origin).href);
              } catch {
                setMessage(m.settings.signOutFailed);
                setBusy(false);
              }
            }}
          >
            {busy ? m.settings.signingOut : m.settings.signOut}
          </button>
        </div>
        {message && (
          <p role="alert" className="border-t border-danger bg-danger-bg px-4 py-3 text-sm text-danger">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
