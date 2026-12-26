"use client";

import { useMessages } from "@/lib/i18n/provider";

import { useEffect, useRef, useState } from "react";
import { ACTION_TIMEOUT_MS } from "@/components/review-contract";

type ExportError = "expired" | "failed" | "timeout" | "shareFailed";

export function ExportButton() {
  const m = useMessages();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ExportError | null>(null);
  const [prepared, setPrepared] = useState<File | null>(null);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    const activeGeneration = generation;
    function leave() {
      activeGeneration.current++;
      request.current?.abort();
      setPrepared(null);
    }
    window.addEventListener("pagehide", leave);
    return () => {
      activeGeneration.current++;
      request.current?.abort();
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  async function share(file: File, current = generation.current) {
    try {
      await navigator.share({ files: [file] });
      if (current === generation.current) setPrepared(null);
    } catch (err) {
      if (current !== generation.current) return;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setPrepared(file);
      } else if (err instanceof DOMException && err.name === "AbortError") {
        setPrepared(null);
      } else {
        setPrepared(null);
        setError("shareFailed");
      }
    }
  }

  async function download() {
    setBusy(true);
    const current = ++generation.current;
    setPrepared(null);
    setError(null);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ACTION_TIMEOUT_MS);
    request.current = controller;
    try {
      const response = await fetch("/api/export", { cache: "no-store", signal: controller.signal });
      if (current !== generation.current) return;
      if (response.status === 401) return setError("expired");
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (current !== generation.current) return;
      const name = response.headers.get("Content-Disposition")?.match(/filename="(orbit-\d{4}-\d{2}-\d{2}\.json)"/)?.[1] ?? "orbit.json";
      const file = new File([blob], name, { type: "application/json" });
      if (navigator.canShare?.({ files: [file] })) {
        await share(file, current);
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch {
      if (timedOut) setError("timeout");
      else if (!controller.signal.aborted) setError("failed");
    } finally {
      clearTimeout(timer);
      if (request.current === controller) request.current = null;
      if (current === generation.current) setBusy(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex flex-wrap gap-2 p-4">
        <button type="button" className="button" disabled={busy} onClick={download}>
          {busy ? m.exportButton.downloading : m.exportButton.download}
        </button>
        {prepared && <button type="button" className="button" disabled={busy} onClick={async () => { setBusy(true); try { await share(prepared); } finally { setBusy(false); } }}>{m.exportButton.saveFile}</button>}
        <p className="w-full text-xs text-muted">{m.files.exportNote}</p>
      </div>
      {busy && <p role="status" className="border-b border-line px-4 py-3 text-sm text-muted">{m.exportButton.preparing}</p>}
      {prepared && <p role="status" className="border-b border-line px-4 py-3 text-sm text-muted">{m.exportButton.ready}</p>}
      {error && <p role="alert" className="border-b border-line px-4 py-3 text-sm text-danger">
        {error === "expired"
          ? <>{m.exportButton.sessionExpired} <a className="underline" href="/login">{m.exportButton.signIn}</a>.</>
          : error === "shareFailed"
            ? m.exportButton.shareFailed
            : error === "timeout"
              ? m.exportButton.timeout
              : m.exportButton.downloadFailed}
      </p>}
    </div>
  );
}
