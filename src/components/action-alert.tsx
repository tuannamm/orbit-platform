"use client";

import { useMessages } from "@/lib/i18n/provider";
import { isErrorKey } from "@/lib/i18n/errors";
export type InlineError = {
  message: string;
  unauthenticated: boolean;
};

export function withReminderWarning(message: string, warning: boolean | undefined, warningText: string): string {
  return warning ? `${message} ${warningText}` : message;
}

export function ActionAlert({ error, className = "" }: { error: InlineError; className?: string }) {
  const m = useMessages();
  return (
    <p
      role="alert"
      className={`rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger ${className}`}
    >
      {isErrorKey(error.message) ? m.errors[error.message] : error.message}
      {error.unauthenticated && (
        <>
          {" "}
          <a href="/login" target="_blank" rel="noopener noreferrer" className="underline">
            {m.actionAlert.signInNewTab}
          </a>
        </>
      )}
    </p>
  );
}
