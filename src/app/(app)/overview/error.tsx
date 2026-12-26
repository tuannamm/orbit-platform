"use client";

import { useMessages } from "@/lib/i18n/provider";

export default function OverviewError({ retry }: { error: unknown; retry: () => void }) {
  const m = useMessages();
  return <div className="mx-auto max-w-md rounded-xl border border-line bg-surface p-5">
    <h1 className="text-xl font-semibold">{m.AppOverviewError.title}</h1>
    <p role="alert" className="mt-2 text-sm text-muted">{m.AppOverviewError.connectionHint}</p>
    <button type="button" className="button button-primary mt-4" onClick={retry}>{m.AppOverviewError.retry}</button>
  </div>;
}
