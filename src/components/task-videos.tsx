"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { changeTaskVideos } from "@/app/actions";
import { scrollAtEdge } from "./drag-handle";
import { useSwipeLeft } from "./use-swipe-left";
import type { Task, TaskVideo } from "@/db/schema";
import { clock, youtubeIds, youtubeLink } from "@/lib/course";
import type { VideoChange } from "@/lib/task-videos";
import { useMessages } from "@/lib/i18n/provider";

const icon = <svg width="26" height="20" viewBox="0 0 26 20" aria-hidden="true">
        <rect y="1" width="26" height="18" rx="5" fill="#f03" />
        <path fill="white" d="M10.5 6v8l7-4z" />
      </svg>;

export function VideoLinksField({ value, onChange, disabled }: { value: string; onChange: (text: string) => void; disabled: boolean }) {
  const labels = useMessages().taskVideos;
  return <label className="relative block">
    <span className="pointer-events-none absolute top-3 left-3 [&_svg]:w-5">{icon}</span>
    <textarea name="videoLinks" rows={value ? 2 : 1} className="field block resize-none pl-10" maxLength={32000}
      aria-label={labels.paste} placeholder={labels.links} value={value} disabled={disabled} spellCheck={false}
      autoCapitalize="none" onChange={event => onChange(event.target.value)} />
  </label>;
}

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
    {open && <dialog ref={dialog} onPointerDown={e => e.stopPropagation()} onClose={() => setOpen(false)} aria-label={m.title} onCancel={e => { if (pending) e.preventDefault(); }}
      className="m-auto max-h-[85dvh] w-[min(94vw,32rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-3 pb-3 text-left text-sm font-normal text-ink backdrop:bg-black/50">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-bg py-1">
        {icon}<h3 className="font-semibold">{m.title}</h3>
        <button type="button" disabled={pending} aria-label={projects.close} className="row-toggle ml-auto" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      {videos.length > 0 && <div className="flex justify-between py-2 text-muted tabular-nums">
        <span>{done}/{videos.length}</span><span>{m.remaining} {clock(remaining)}</span>
      </div>}
      <div>
        {videos.map((video, i) => <VideoRow key={video.id} video={video} pending={pending} update={update}
          before={videos[i-1]?.id} after={videos[i+1]?.id} />)}
      </div>
      <div className="mt-3 flex items-end gap-2">
        <textarea rows={2} maxLength={32000} className="field min-w-0 flex-1" aria-label={m.paste} placeholder={m.paste} disabled={pending}
          value={input} onChange={e => setInput(e.target.value)} />
        <button type="button" className="button button-primary" disabled={pending || !input.trim()} onClick={() => update({kind:"add", text:input})}>{m.add}</button>
      </div>
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </dialog>}
  </>;
}

function VideoRow({ video, before, after, pending, update }: {
  video: TaskVideo; before?: string; after?: string; pending: boolean; update: (change: VideoChange) => void;
}) {
  const { taskVideos: m, projects } = useMessages();
  const { id, title, done, seconds } = video;
  const href = "https://www.youtube.com/watch?v=" + id;
  const cancel = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cancel.current?.(), []);
  function remove() {
    if (!pending && window.confirm(m.confirm + "\n" + title)) update({ kind: "remove", id });
  }
  const { blockClick: blockClickRef, gesture: gestureRef, handlers, offset } = useSwipeLeft(!pending, remove, false, true);

  function start(event: React.PointerEvent<HTMLDivElement>) {
    cancel.current?.();
    blockClickRef.current = false;
    handlers.onPointerDown?.(event);
    if (!gestureRef.current || gestureRef.current.id !== event.pointerId) return;
    const row = event.currentTarget;
    const dialog = row.closest("dialog")!;
    const list = row.parentElement!.parentElement!;
    const { pointerId, clientX, clientY } = event;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let held = false, moving = false, frame = 0, y = clientY;
    let target: HTMLElement | undefined;
    const scroll = dialog.scrollTop;
    const hold = window.setTimeout(() => {
      held = true;
      row.setPointerCapture(pointerId);
      row.classList.add("bg-surface-2", "rounded-lg", "shadow-md", "z-10");
      blockClickRef.current = true;
    }, 400);

    function draw() {
      scrollAtEdge(dialog, y);
      row.style.translate = "0 " + (y - clientY + dialog.scrollTop - scroll) + "px";
      const rows = Array.from(list.children) as HTMLElement[];
      const next = rows.find(el => y <= el.getBoundingClientRect().bottom) ?? rows.at(-1);
      if (target !== next) {
        target?.classList.remove("border-t-accent", "border-b-accent");
        target = next;
        if (target && target !== row.parentElement) {
          target.classList.add(rows.indexOf(target) < rows.indexOf(row.parentElement!) ? "border-t-accent" : "border-b-accent");
        }
      }
      frame = requestAnimationFrame(draw);
    }
    function stop() {
      clearTimeout(hold);
      controller.abort();
      cancelAnimationFrame(frame);
      target?.classList.remove("border-t-accent", "border-b-accent");
      row.style.translate = "";
      row.classList.remove("bg-surface-2", "rounded-lg", "shadow-md", "z-10");
      cancel.current = null;
    }
    cancel.current = stop;
    // Allow scrolling until a long press claims the gesture.
    row.addEventListener("touchmove", e => {
      if (held && e.cancelable) e.preventDefault();
    }, { ...options, passive: false });
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - clientX, dy = e.clientY - clientY;
      if (Math.hypot(dx, dy) < 8 && !moving) return;
      if (!held || (!moving && Math.abs(dx) > Math.abs(dy))) return stop();
      y = e.clientY;
      if (!moving) {
        moving = true;
        gestureRef.current = null;
        draw();
      }
    }, { ...options, capture: true });
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      stop();
      const over = target?.dataset.video;
      if (moving && over && over !== id) update({ kind: "move", id, over });
    }, options);
    window.addEventListener("pointercancel", stop, options);
    window.addEventListener("blur", stop, options);
  }

  return <div data-video={id} className="relative border-y border-t-transparent border-b-line">
    {offset < 0 && <div className="absolute inset-0 flex items-center justify-end bg-danger px-4 text-surface">{projects.delete}</div>}
    <div {...handlers} onPointerDown={start} onContextMenu={e => e.preventDefault()} onDragStart={e => e.preventDefault()}
      className="relative flex touch-pan-y items-center gap-1 bg-bg select-none [-webkit-touch-callout:none]"
      style={{ transform: `translateX(${offset}px)`, clipPath: offset ? `inset(0 0 0 ${-offset}px)` : undefined }}
      onKeyDown={e => {
        if (pending || e.repeat) return;
        if (e.key === "Delete") { e.preventDefault(); remove(); }
        const over = e.key === "ArrowUp" ? before : e.key === "ArrowDown" ? after : undefined;
        if (e.altKey && over) { e.preventDefault(); update({ kind: "move", id, over }); }
      }}>
      <label className="grid size-11 shrink-0 place-items-center">
        <input type="checkbox" className="size-5 accent-accent" checked={done} aria-label={title} disabled={pending}
          onChange={() => update({ kind: "done", id, done: !done })} />
      </label>
      <a href={href} target="_blank" rel="noopener noreferrer" draggable={false}
        className={`flex min-h-11 min-w-0 flex-1 items-center py-3 wrap-anywhere hover:underline ${done ? "text-muted line-through" : ""}`}>{title}</a>
      <YoutubeButton href={href} seconds={seconds} />
      <button type="button" className="sr-only focus:not-sr-only focus:absolute focus:inset-0 focus:bg-surface" disabled={!before || pending} onClick={() => before && update({ kind: "move", id, over: before })}>{m.up} {title}</button>
      <button type="button" className="sr-only focus:not-sr-only focus:absolute focus:inset-0 focus:bg-surface" disabled={!after || pending} onClick={() => after && update({ kind: "move", id, over: after })}>{m.down} {title}</button>
      <button type="button" className="sr-only focus:not-sr-only focus:absolute focus:inset-0 focus:bg-surface" disabled={pending} onClick={remove}>{projects.delete} {title}</button>
    </div>
  </div>;
}
