"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronUp, ChevronDown, Plus, Trash2, X } from "lucide-react";
import { changeTaskVideos } from "@/app/actions";
import type { Task } from "@/db/schema";
import { clock, youtubeIds, youtubeLink } from "@/lib/course";
import type { VideoChange } from "@/lib/task-videos";
import { useMessages } from "@/lib/i18n/provider";

const icon = <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
        <rect y="1" width="26" height="18" rx="5" fill="#f03" />
        <path fill="white" d="M10.5 6v8l7-4z" />
      </svg>;

export function YoutubeButton({ href, seconds }: { href: string; seconds?: number }) {
  const label = useMessages().projects.watchYoutube;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={seconds ? `${label} · ${clock(seconds)}` : label} title={label}
      className={`inline-flex h-11 shrink-0 items-center justify-center rounded-lg hover:bg-line ${seconds ? "gap-1 px-1 text-xs font-medium tabular-nums text-muted sm:text-sm [&_svg]:w-5" : "w-11"}`}>
      {icon}
      {seconds && clock(seconds)}
    </a>
  );
}

export function TaskVideos({ task, notes = task.notes, manage = false }: { task: Task; notes?: string; manage?: boolean }) {
  const { taskVideos: m, projects } = useMessages();
  const dialog = useRef<HTMLDialogElement>(null);
  const [local, setLocal] = useState<{ source: Task["videos"]; rows: Task["videos"] }>();
  const videos = (local && local.source === task.videos ? local.rows : task.videos) ?? [];
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const done = videos.filter(v => v.done).length;
  const remaining = videos.reduce((sum, v) => sum + (v.done ? 0 : v.seconds), 0);
  const url = (id: string) => "https://www.youtube.com/watch?v=" + id;
  if (!open && !manage && videos.length === 1) return <YoutubeButton href={url(videos[0].id)} seconds={videos[0].seconds} />;
  if (!open && !manage && !videos.length && youtubeIds(notes).length < 2) {
    const href = youtubeLink(notes);
    return href ? <YoutubeButton href={href} /> : null;
  }

  async function update(change: VideoChange) {
    if (pending) return;
    setPending(true);
    setError("");
    const result = await changeTaskVideos(task.id, change).catch(() => "failed" as const);
    if (typeof result === "string") setError(result === "missingKey" ? projects.missingKey : m[result]);
    else {
      setLocal({ source: task.videos, rows: result });
      if (change.kind === "add") setInput("");
    }
    setPending(false);
  }

  return <>
    <button type="button" aria-label={m.title} title={m.title} aria-haspopup="dialog" data-keep-editors=""
      className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm text-muted tabular-nums hover:bg-surface-2 [&_svg:first-child]:w-5"
      onClick={() => {
        if (!videos.length && !input) setInput(youtubeIds(notes).map(url).join("\n"));
        setOpen(true);
      }}>
      {icon}{videos.length ? `${done}/${videos.length}` : <Plus size={16} />}
    </button>
    {open && <dialog ref={dialog} onClose={() => setOpen(false)} aria-label={m.title} onCancel={e => { if (pending) e.preventDefault(); }}
      className="m-auto max-h-[85dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-3 pb-3 text-left text-sm font-normal text-ink backdrop:bg-black/50">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-bg py-1">
        {icon}<h3 className="font-semibold">{m.title}</h3>
        <button type="button" disabled={pending} aria-label={projects.close} className="row-toggle ml-auto" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      {videos.length > 0 && <div className="flex justify-between py-2 text-muted tabular-nums">
        <span>{done}/{videos.length}</span><span>{m.remaining} {clock(remaining)}</span>
      </div>}
      {videos.map((v, i) => <div key={v.id} className="border-b border-line pt-2">
        <div className="flex items-start">
          <label className="grid size-11 shrink-0 place-items-center">
            <input type="checkbox" className="size-5 accent-accent" checked={v.done} aria-label={v.title} disabled={pending}
              onChange={() => update({kind:"done", id:v.id, done:!v.done})} />
          </label>
          <a href={url(v.id)} target="_blank" rel="noopener noreferrer" className={`min-h-11 flex-1 pt-3 wrap-anywhere hover:underline ${v.done ? "text-muted line-through" : ""}`}>{v.title}</a>
        </div>
        <div className="flex items-center pl-10">
          <YoutubeButton href={url(v.id)} seconds={v.seconds} />
          <button type="button" className="row-toggle ml-auto" aria-label={m.up + " · " + v.title} disabled={pending || !i} onClick={() => update({kind:"up", id:v.id})}><ChevronUp size={17}/></button>
          <button type="button" className="row-toggle" aria-label={m.down + " · " + v.title} disabled={pending || i === videos.length-1} onClick={() => update({kind:"down", id:v.id})}><ChevronDown size={17}/></button>
          <button type="button" className="row-toggle hover:text-danger" disabled={pending} aria-label={projects.delete + " · " + v.title}
            onClick={() => { if (window.confirm(m.confirm)) void update({kind:"remove", id:v.id}); }}><Trash2 size={16}/></button>
        </div>
      </div>)}
      <div className="mt-3 flex items-end gap-2">
        <textarea rows={2} maxLength={32000} className="field min-w-0 flex-1" aria-label={m.paste} placeholder={m.paste} disabled={pending}
          value={input} onChange={e => setInput(e.target.value)} />
        <button type="button" className="button button-primary" disabled={pending || !input.trim()} onClick={() => update({kind:"add", text:input})}>{m.add}</button>
      </div>
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </dialog>}
  </>;
}
