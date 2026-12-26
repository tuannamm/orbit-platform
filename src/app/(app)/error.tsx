"use client";

import { useMessages } from "@/lib/i18n/provider";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  const m = useMessages();
  return (
    <div className="mx-auto max-w-md rounded-xl border border-line bg-surface p-6">
      <h1 className="mb-2 text-xl font-bold">{m.AppError.title}</h1>
      <p role="alert" className="mb-4 text-sm text-muted">
        {m.AppError.unsavedChangesHint}</p>
      <button type="button" className="button button-primary" onClick={() => retry()}>
        {m.AppError.retry}</button>
    </div>
  );
}
