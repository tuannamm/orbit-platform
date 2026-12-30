"use client";

import { useState, useTransition } from "react";
import { useSwipeLeft } from "@/components/use-swipe-left";
import { useMessages } from "@/lib/i18n/provider";
import type { OwnedFile } from "@/lib/storage-usage";
import { removeFile } from "./actions";

type FileItem = OwnedFile & { size: string };

function FileRow({ file, pending, remove }: { file: FileItem; pending: boolean; remove: () => void }) {
  const m = useMessages();
  const { handlers, offset, dragging } = useSwipeLeft(!pending, remove);
  return <li className="relative overflow-clip">
    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-end bg-danger px-4 text-surface">{m.swipeRow.delete}</div>
    <div {...handlers} style={{ transform: `translateX(${offset}px)` }}
      className={`relative flex touch-pan-y items-center gap-2 bg-bg py-2 ${dragging ? "" : "motion-safe:transition-transform"}`}>
      <div className="min-w-0 flex-1 wrap-anywhere">{file.name}<div className="text-xs text-muted">{file.app}</div></div>
      <span className="shrink-0">{file.size}</span>
      <button type="button" disabled={pending} aria-label={`${m.swipeRow.delete} · ${file.name}`} onClick={remove}
        className="min-h-11 min-w-11 cursor-pointer text-danger disabled:opacity-50">{m.swipeRow.delete}</button>
    </div>
  </li>;
}

export function FileList({ files }: { files: FileItem[] }) {
  const m = useMessages();
  const [count, setCount] = useState(10);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<"deleted" | "cleanup" | "failed">();
  function remove(file: FileItem) {
    if (pending || !window.confirm([`${file.app} · ${file.name} (${file.size})`, m.preferences.confirm,
      file.app === "Notes" ? m.preferences.unlink : ""].filter(Boolean).join("\n"))) return;
    setResult(undefined);
    start(async () => {
      try { setResult(await removeFile(file)); }
      catch { setResult("failed"); }
    });
  }
  return <>
    {result === "failed" ? <p role="alert" className="text-sm text-danger">{m.errors.delete}</p>
      : <p role="status" className="text-sm text-muted empty:hidden">{pending ? m.launcher.loading : result && m.preferences[result]}</p>}
    {files.length > 0 && <details>
      <summary className="cursor-pointer py-3 font-semibold">{m.preferences.largest} · {files.length}</summary>
      <ol className="divide-y divide-line text-sm">
        {files.slice(0, count).map(file => <FileRow key={file.app + file.id} file={file} pending={pending} remove={() => remove(file)} />)}
      </ol>
      {files.length > count && <button type="button" className="button button-quiet w-full" onClick={() => setCount(count + 10)}>{m.journal.more}</button>}
    </details>}
  </>;
}
