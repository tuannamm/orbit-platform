"use client";

import { useMessages } from "@/lib/i18n/provider";

export default function CalendarError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const m = useMessages();
  return <section aria-labelledby="calendar-error"><h1 id="calendar-error" className="text-2xl font-semibold">{m.AppCalendarError.title}</h1><p className="mt-2 text-muted">{m.AppCalendarError.connectionHint}</p><button type="button" className="button mt-4" onClick={reset}>{m.AppCalendarError.retry}</button></section>;
}
