"use client";

import { ArrowDown, ChevronDown, FileText, Link2, Network, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useMessages } from "@/lib/i18n/provider";
import { EmptyState } from "./empty-state";

type Neighbor = { id: string; title: string };
type Props = {
  links: { incoming: Neighbor[]; outgoing: Neighbor[] };
  title: string;
  pending: boolean;
  onNavigate: (id: string) => void;
};

export function Backlinks({ links, pending, onNavigate }: Props) {
  const m = useMessages().notes;
  if (!links.incoming.length) return null;

  return <details className="group shrink-0 border-t border-line py-2">
    <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
      <Link2 size={16} className="text-accent" />
      {m.backlinks} <span className="text-muted tabular-nums">{links.incoming.length}</span>
      <ChevronDown size={16} className="ml-auto text-muted group-open:rotate-180" />
    </summary>
    {links.incoming.map(note =>
      <button key={note.id} type="button" disabled={pending} onClick={() => onNavigate(note.id)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-surface-2">
        <FileText size={15} className="shrink-0 text-muted" />
        <span className="wrap-anywhere">{note.title || m.untitled}</span>
      </button>
    )}
  </details>;
}

export function NotesGraph({ links, title, pending, onNavigate }: Props) {
  const m = useMessages().notes;
  const dialog = useRef<HTMLDialogElement>(null);
  const center = useRef<HTMLHeadingElement>(null);

  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    center.current?.scrollIntoView({ block: "center" });
  }, [open]);

  function branch(direction: keyof Props["links"]) {
    const notes = links[direction];
    if (!notes.length) return null;
    const incoming = direction === "incoming";
    return <section aria-label={m[direction]} className={`flex ${incoming ? "flex-col-reverse" : "flex-col"}`}>
      <div className="relative py-3">
        <div className="absolute inset-y-0 left-1/2 w-px bg-muted/50" />
        <h3 className="relative mx-auto flex w-fit items-center gap-1.5 bg-bg px-2 py-1 text-xs font-medium text-muted">
          <ArrowDown size={14} />{m[direction]} · {notes.length}
        </h3>
      </div>
      <div className="grid grid-cols-2 gap-x-8 gap-y-3">
        {notes.map(note =>
          <button key={note.id} type="button" disabled={pending} onClick={() => {
            dialog.current?.close();
            onNavigate(note.id);
          }} className={`relative min-h-12 cursor-pointer rounded-xl border border-line bg-surface px-2 py-2 text-sm font-medium wrap-anywhere hover:border-accent hover:text-accent
            only:col-span-2 only:mx-auto only:w-2/3 only:after:hidden only:before:hidden
            after:absolute after:top-1/2 after:w-[calc(1rem+1px)] after:border-t after:border-muted/50 odd:after:left-full even:after:right-full
            odd:before:absolute odd:before:-right-[calc(1rem+2px)] odd:before:-inset-y-[7px] odd:before:border-l odd:before:border-muted/50
            ${incoming ? "odd:first:before:top-1/2" : "odd:nth-last-[-n+2]:before:bottom-1/2"}`}>
            {note.title || m.untitled}
          </button>
        )}
      </div>
    </section>;
  }

  return <>
    <button type="button" disabled={pending} className="row-toggle" aria-label={m.graph} title={m.graph}
      aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Network size={18} />
    </button>
    {open && <dialog ref={dialog} onClose={() => setOpen(false)} aria-label={m.graph}
      className="m-auto max-h-[85dvh] w-[min(94vw,34rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-4 pb-5 text-ink backdrop:bg-black/50">
      <div className="sticky top-0 z-10 -mr-2 mb-3 flex items-center justify-between bg-bg py-1">
        <h2 className="font-semibold">{m.graph}</h2>
        <button type="button" className="row-toggle" aria-label={m.close} onClick={() => dialog.current?.close()}>
          <X size={18} />
        </button>
      </div>
      {branch("incoming")}
      <h3 ref={center} className="mx-auto w-fit max-w-4/5 rounded-xl border border-cat-orange/50 bg-cat-orange-soft px-4 py-3 text-center font-semibold wrap-anywhere text-cat-orange">
        {title || m.untitled}
      </h3>
      {branch("outgoing")}
      {!links.incoming.length && !links.outgoing.length && <EmptyState label={m.noLinks} compact />}
    </dialog>}
  </>;
}
