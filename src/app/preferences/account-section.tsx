"use client";

import { useState } from "react";
import { removePush } from "@/app/(app)/settings/actions";
import { authClient } from "@/lib/auth-client";
import { useMessages } from "@/lib/i18n/provider";

export function AccountSection({ email }: { email: string }) {
  const m = useMessages();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  return (
    <section className="mb-5 space-y-2" aria-labelledby="account-heading">
      <div className="bloc-heading-row">
        <h2 id="account-heading" className="bloc-heading">
          {m.settings.account}</h2>
      </div>
      <div className="rounded-2xl border border-line bg-surface">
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
