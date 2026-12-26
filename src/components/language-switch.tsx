"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setLocale } from "@/app/(app)/settings/actions";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { errorMessage } from "@/lib/i18n/errors";

export function LanguageSwitch() {
  const locale = useLocale(), m = useMessages(), router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <section className="mb-4 space-y-2">
    <label className="flex items-center justify-between gap-3 text-sm font-semibold">
      {m.language.label}
      <select className="field w-auto" value={locale} disabled={busy} onChange={async event => {
        setBusy(true);
        setError("");
        try {
          const result = await setLocale(event.target.value);
          if (!result.ok) setError(errorMessage(m, result.error, result.params));
          else router.refresh();
        } catch {
          setError(m.errors.save);
        } finally {
          setBusy(false);
        }
      }}>
        <option value="en" lang="en">{m.language.english}</option>
        <option value="vi" lang="vi">{m.language.vietnamese}</option>
      </select>
    </label>
    {busy && <p role="status">{m.language.saving}</p>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </section>;
}
