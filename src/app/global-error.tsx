"use client";

export default function GlobalError() {
  return (
    <html lang="vi">
      <head>
        <style>{`
          :root {
            color-scheme: light dark;
            --ge-bg: #f2f4f7;
            --ge-surface: #ffffff;
            --ge-ink: #14181f;
            --ge-muted: #4a5260;
            --ge-line: #d2d8e0;
            --ge-rule: #14181f;
            --ge-btn-bg: #14181f;
            --ge-btn-ink: #ffffff;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --ge-bg: #111316;
              --ge-surface: #181b20;
              --ge-ink: #e6e9ee;
              --ge-muted: #a7b0bc;
              --ge-line: #2f353e;
              --ge-rule: #d8dee7;
              --ge-btn-bg: #e6e9ee;
              --ge-btn-ink: #111316;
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
            border-top: 2px solid var(--ge-rule);
            padding: 24px;
          }
          h1 { margin: 0 0 8px; font-size: 1.5rem; font-weight: 700; }
          p { margin: 0 0 20px; line-height: 1.5; color: var(--ge-muted); }
          button {
            min-height: 44px;
            padding: 10px 18px;
            border: 1px solid var(--ge-btn-bg);
            border-radius: 4px;
            background-color: var(--ge-btn-bg);
            color: var(--ge-btn-ink);
            font-size: 0.9375rem;
            font-weight: 600;
            cursor: pointer;
          }
          button:focus-visible { outline: 3px solid var(--ge-ink); outline-offset: 2px; }
        `}</style>
      </head>
      <body>
        <main>
          <h1>Chưa tải được Orbit</h1>
          <p role="alert">
            Máy chủ hoặc cơ sở dữ liệu tạm thời không phản hồi. Hãy đợi một chút rồi thử lại.
          </p>
          <button type="button" onClick={() => window.location.reload()}>
            Thử lại
          </button>
        </main>
      </body>
    </html>
  );
}
