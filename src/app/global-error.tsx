"use client";

import { useSyncExternalStore } from "react";
import { browserLocale } from "@/lib/i18n/provider";
import { messagesFor } from "@/lib/i18n/messages";

export default function GlobalError() {
  const locale = useSyncExternalStore(() => () => {}, browserLocale, () => "en" as const);
  const m = messagesFor(locale);
  return (
    <html lang={locale}>
      <head>
        <style>{`
          :root {
            color-scheme: light dark;
            --ge-bg: #f4f6f5;
            --ge-surface: #ffffff;
            --ge-ink: #17211f;
            --ge-muted: #5a6865;
            --ge-line: #d9e0de;
            --ge-btn-bg: #0b6b5c;
            --ge-btn-ink: #ffffff;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --ge-bg: #101514;
              --ge-surface: #1a2120;
              --ge-ink: #e8eeec;
              --ge-muted: #9aaaa6;
              --ge-line: #2d3836;
              --ge-btn-bg: #6cd0bd;
              --ge-btn-ink: #0c1f1b;
            }
          }
          body {
            margin: 0;
            min-height: 100dvh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px 16px;
            font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
            background-color: var(--ge-bg);
            color: var(--ge-ink);
          }
          main {
            width: 100%;
            max-width: 440px;
            background-color: var(--ge-surface);
            border: 1px solid var(--ge-line);
            border-radius: 12px;
            padding: 24px;
          }
          h1 { margin: 0 0 8px; font-size: 1.5rem; font-weight: 600; }
          p { margin: 0 0 20px; line-height: 1.5; color: var(--ge-muted); }
          button {
            min-height: 44px;
            padding: 10px 18px;
            border: 1px solid var(--ge-btn-bg);
            border-radius: 8px;
            background-color: var(--ge-btn-bg);
            color: var(--ge-btn-ink);
            font-size: 0.9375rem;
            font-weight: 500;
            cursor: pointer;
          }
          button:focus-visible { outline: 2px solid var(--ge-btn-bg); outline-offset: 2px; }
        `}</style>
      </head>
      <body>
        <main>
          <h1>{m.globalError.title}</h1>
          <p role="alert">
            {m.globalError.unavailableHint}</p>
          <button type="button" onClick={() => window.location.reload()}>
            {m.globalError.retry}</button>
        </main>
      </body>
    </html>
  );
}
