"use client";

import { useState, useTransition } from "react";
import { ImageLightbox } from "@/components/image-lightbox";
import { useSwipeLeft } from "@/components/use-swipe-left";
import { useMessages } from "@/lib/i18n/provider";
import type { OwnedFile } from "@/lib/storage-usage";
import { removeFile } from "./actions";

type FileItem = OwnedFile & { size: string };

function FileRow({ file, pending, remove }: { file: FileItem; pending: boolean; remove: () => boolean }) {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const { handlers, offset, dragging } = useSwipeLeft(!pending, remove);
  const label = <span className="min-w-0 wrap-anywhere">{file.name}<span className="block text-xs text-muted">{file.app}</span></span>;
  return <li className="relative overflow-clip">
    <div aria-hidden="true" className="absolute inset-0 flex items-center justify-end bg-danger px-4 text-surface">{m.swipeRow.delete}</div>
    <div {...handlers} style={{ transform: `translateX(${offset}px)` }}
      className={`relative flex touch-pan-y items-center gap-2 bg-bg py-2 ${dragging ? "" : "motion-safe:transition-transform"}`}>
      {file.preview ? <button type="button" aria-label={m.files.openImage(file.name)} aria-haspopup="dialog"
        disabled={pending} onClick={() => setOpen(true)} className="flex min-w-0 flex-1 cursor-zoom-in items-center gap-2 text-left hover:text-accent">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={file.preview} alt="" loading="lazy" draggable={false} className="size-11 shrink-0 rounded-lg bg-surface-2 object-cover" />
        {label}
      </button> : <div className="min-w-0 flex-1">{label}</div>}
      <span className="shrink-0">{file.size}</span>
      <button type="button" disabled={pending} aria-label={`${m.swipeRow.delete} · ${file.name}`} onClick={remove}
        className="min-h-11 min-w-11 cursor-pointer text-danger disabled:opacity-50">{m.swipeRow.delete}</button>
    </div>
    {open && file.preview && <ImageLightbox images={[{ name: file.name, src: file.preview }]} index={0} src={image => image.src}
      closeOnBackground onClose={() => setOpen(false)} onDelete={() => { if (remove()) setOpen(false); }} />}
  </li>;
}

export function FileList({ files }: { files: FileItem[] }) {
  const m = useMessages();
  const [count, setCount] = useState(10);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<"deleted" | "cleanup" | "failed">();
  function remove(file: FileItem) {
    if (pending || !window.confirm([`${file.app} · ${file.name} (${file.size})`, m.preferences.confirm,
      file.app === "Notes" ? m.preferences.unlink : ""].filter(Boolean).join("\n"))) return false;
    setResult(undefined);
    start(async () => {
      try { setResult(await removeFile(file)); }
      catch { setResult("failed"); }
    });
    return true;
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
