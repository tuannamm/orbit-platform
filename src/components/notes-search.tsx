"use client";

import { Code, Folder, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { TIME_ZONE, vietnamDate } from "@/lib/i18n/format";
import { useMessages } from "@/lib/i18n/provider";
import { loadPage } from "@/app/notes/actions";
import { searchPreview, type SearchHit, type SearchFilters, type SearchPart } from "@/lib/notes-search";
import type { Note, NotesData } from "@/lib/notes-types";
import { DatePickerField } from "./date-picker";
import { EmptyState } from "./empty-state";
import { useSwipeLeft } from "./use-swipe-left";
import type { Reorder, StartMove } from "./notes-drag";
import { folderTree } from "./notes-organizer";

function highlight(parts: SearchPart[]) {
  return parts.map(({ text, match }, i) => match
    ? <mark key={i} className="rounded-sm bg-cat-orange-soft text-cat-orange underline decoration-cat-orange/50 underline-offset-2">{text}</mark>
    : text);
}

const date = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "2-digit", timeZone: TIME_ZONE,
});

function NoteRow({ order, children, pending, onRemove }: {
  order?: string; children: React.ReactNode; pending: boolean; onRemove: () => void;
}) {
  const { notes: m, swipeRow } = useMessages();
  const { handlers, offset, dragging, threshold } = useSwipeLeft(!pending, onRemove);
  return <li data-order={order} className="relative data-[over=before]:before:top-0 data-[over=after]:before:bottom-0 data-over:before:absolute data-over:before:inset-x-0 data-over:before:z-10 data-over:before:h-[3px] data-over:before:bg-accent overflow-clip lg:my-1 lg:rounded-xl">
    {offset < 0 && <div aria-hidden className="absolute inset-0 flex items-center justify-end gap-2 bg-danger px-4 text-sm text-surface">
      <Trash2 size={17} />{offset <= -threshold ? swipeRow.releaseToDelete : m.delete}
    </div>}
    <div {...handlers} className="relative touch-pan-y bg-surface transition-transform duration-150 motion-reduce:transition-none select-none [-webkit-touch-callout:none] lg:bg-bg"
      style={{ transform: `translateX(${offset}px)`, transition: dragging ? "none" : undefined }}>
      {children}
    </div>
  </li>;
}

export function NotesSearch({ account, data, pending, heading, onMore, onSelect, onRemove, selectedId, startMove, reorder }: {
  reorder: Reorder; startMove: StartMove; account: string; data: NotesData; pending: boolean; selectedId?: string;
  heading?: string; onRemove: (note: Note) => void; onMore: () => void; onSelect: (id: string) => void;
}) {
  const { notes: m, journal, errors } = useMessages();

  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [filters, updateFilters] = useState<SearchFilters>({});
  const [cursor, setCursor] = useState({ data, offset: 0 });
  const offset = cursor.data === data ? cursor.offset : 0;
  function setOffset(value: number) { setCursor({ data, offset: value }); }
  const [retry, setRetry] = useState(0);
  const request = useMemo(() => ({ query, filters, offset }), [query, filters, offset]);
  const [result, setResult] = useState<{ request: typeof request; hits: SearchHit[]; total: number; failed?: boolean }>();
  const filtered = !!(filters.folderId || filters.tagId || filters.code || filters.from || filters.to);
  const searching = !!query.trim() || filtered;
  const created = searching && filters.dateField === "createdAt";
  const fresh = result?.request === request;
  const hits = useMemo(() => searching
    ? fresh || offset ? result?.hits ?? [] : []
    : data.notes.map(note => searchPreview(note, [])), [searching, fresh, offset, result, data.notes]);
  const enter = useRef(false);
  const selectFirst = useEffectEvent((id: string) => onSelect(id));
  useEffect(() => {
    if (!searching) return;
    let stale = false;
    const timer = window.setTimeout(async () => {
      const page = await loadPage(account, request).catch(() => null);
      if (stale) return;
      if (!page) {
        setResult({ request, hits: [], total: 0, failed: true });
      } else {
        const rows = page.notes.map(note => searchPreview(note, page.terms));
        setResult(prev => ({ request, total: page.total, hits: request.offset && prev
          ? [...prev.hits, ...rows.filter(row => !prev.hits.some(h => h.note.id === row.note.id))] : rows }));
        if (enter.current && rows.length) selectFirst(rows[0].note.id);
      }
      enter.current = false;
    }, request.offset ? 0 : 180);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [account, request, retry, data, searching]);
  function setFilters(next: SearchFilters) {
    enter.current = false;
    setOffset(0);
    updateFilters(next);
  }
  useEffect(() => { panel.current?.scrollTo(0, 0); }, [query, filters]);

  const total = searching ? (fresh ? result.total : 0) : data.total ?? hits.length;
  const folders = new Map(data.folders.map(f => [f.id, f.name]));
  const tags = new Map(data.tags.map(t => [t.id, t.name]));
  return <section data-note-list ref={panel} aria-label={searching ? m.searchNotes : heading} className="min-w-0 overflow-y-auto scroll-pt-14 max-lg:pb-20 lg:border-x lg:border-line lg:px-3">
    <div role="search" className="sticky top-0 z-10 flex items-center gap-1 bg-bg pb-2">
      <div className="relative min-w-0 flex-1">
        <Search size={17} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input aria-keyshortcuts="Meta+k Control+k" type="search" id="notes-search" ref={input} aria-label={m.searchNotes} placeholder={m.searchNotes}
          className="field w-full pl-9! focus-visible:outline-offset-[-2px]!" value={query} autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={512} onChange={e => { enter.current = false; setOffset(0); setQuery(e.target.value); }} onKeyDown={e => {
            if (e.nativeEvent.isComposing || pending) return;
            if (e.key === "Escape") { e.preventDefault(); setQuery(""); setFilters({}); setExpanded(false); }
            if (e.key === "Enter") {
              if (hits.length) onSelect(hits[0].note.id);
              else if (searching && !fresh) enter.current = true;
            }
            if (e.key === "ArrowDown") { e.preventDefault(); panel.current?.querySelector<HTMLButtonElement>("li button")?.focus(); }
          }} />
      </div>
      <button type="button" aria-label={m.filters} title={m.filters} aria-expanded={expanded}
        className="row-toggle relative aria-expanded:bg-cat-orange-soft aria-expanded:text-cat-orange" onClick={() => setExpanded(!expanded)}>
        <SlidersHorizontal size={18} />
        {filtered && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-cat-orange" />}
      </button>
    </div>
    {expanded && <div className="grid grid-cols-2 gap-2 [&_.date-field_.field]:px-2 [&_.date-field_.field]:text-sm">
      <select className="field min-w-0" aria-label={m.folder} value={filters.folderId ?? ""}
        onChange={e => setFilters({ ...filters, folderId: e.target.value || undefined })}>
        <option value="">{m.allFolders}</option>
        <option value="inbox">{m.inbox}</option>
        {folderTree(data.folders).map(f => <option key={f.id} value={f.id}>{f.path}</option>)}
      </select>
      <select className="field min-w-0" aria-label={m.tags} value={filters.tagId ?? ""}
        onChange={e => setFilters({ ...filters, tagId: e.target.value || undefined })}>
        <option value="">{m.allTags}</option>
        {data.tags.map(t => <option key={t.id} value={t.id}>#{t.name}</option>)}
      </select>
      <div className="col-span-2 flex gap-2">
        <select className="field min-w-0 flex-1" aria-label={created ? m.created : m.updated} value={filters.dateField ?? "updatedAt"}
          onChange={e => setFilters({ ...filters, dateField: e.target.value === "createdAt" ? "createdAt" : "updatedAt" })}>
          <option value="updatedAt">{m.updated}</option>
          <option value="createdAt">{m.created}</option>
        </select>
        <button type="button" className="button px-2 aria-pressed:bg-cat-orange-soft aria-pressed:text-cat-orange" aria-pressed={!!filters.code}
          onClick={() => setFilters({ ...filters, code: !filters.code })}><Code size={16} />{m.hasCode}</button>
      </div>
      <DatePickerField label={m.from} title={m.from} today={vietnamDate()} value={filters.from ?? null}
        onChange={from => setFilters({ ...filters, from: from ?? undefined, to: from && filters.to && filters.to < from ? undefined : filters.to })} />
      <DatePickerField label={m.to} title={m.to} today={vietnamDate()} value={filters.to ?? null} min={filters.from}
        onChange={to => setFilters({ ...filters, to: to ?? undefined })} />
    </div>}
    {!searching ? <div className="flex min-h-11 items-center justify-between gap-2">
      <h2 className="truncate font-semibold" title={heading}>{heading}</h2>
      <span className="text-sm text-muted tabular-nums">{total}</span>
    </div> : <div className="flex min-h-11 items-center justify-between gap-2 text-xs text-muted">
      <span role="status">{fresh ? m.results(result.total) : journal.loading}</span>
      {filtered && <button type="button" className="min-h-11 cursor-pointer text-accent" onClick={() => setFilters({})}>{m.clearFilters}</button>}
    </div>}
    {searching && fresh && result.failed ? <button type="button" className="button" onClick={() => { setOffset(0); setRetry(r => r + 1); }}>{errors.load} {m.retry}</button> :
    !hits.length ? (!searching || fresh) && <EmptyState label={searching ? m.noMatches : m.empty} /> :
      <ul className="divide-y divide-line max-lg:overflow-hidden max-lg:rounded-xl max-lg:border max-lg:border-line max-lg:bg-surface">
        {hits.map(({ note, title, snippet }, index) => {
          const stamp = created && note.createdAt ? note.createdAt : note.updatedAt;
          return <NoteRow order={searching ? undefined : note.id} key={note.id} pending={pending} onRemove={() => onRemove(note)}>
            <button type="button" disabled={pending} aria-keyshortcuts="Delete" aria-current={selectedId === note.id || undefined}
              className="block w-full cursor-pointer space-y-1 px-3 py-3 text-left outline-offset-[-2px] hover:bg-surface-2 lg:aria-current:bg-cat-orange-soft"
              onPointerDown={e => startMove(e, note)} onContextMenu={e => e.preventDefault()}
              onClick={() => onSelect(note.id)}
              onKeyDown={e => {
                if (e.key === "Delete") { e.preventDefault(); if (!e.repeat) onRemove(note); return; }
                if (e.key === "Escape") return input.current?.focus();
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                e.preventDefault();
                if (e.altKey && !searching) {
                  const down = e.key === "ArrowDown";
                  const adjacent = hits[index + (down ? 1 : -1)];
                  if (adjacent) reorder(note.id, adjacent.note.id, down);
                  return;
                }
                const item = e.currentTarget.closest("li");
                const next = e.key === "ArrowUp" ? item?.previousElementSibling : item?.nextElementSibling;
                if (next) next.querySelector("button")?.focus();
                else if (e.key === "ArrowUp") input.current?.focus();
              }}>
              <span className={searching ? "line-clamp-2 font-semibold wrap-anywhere" : "block truncate font-semibold"}>{note.title ? highlight(title) : m.untitled}</span>
              {!!snippet.length && <span className={`text-sm wrap-anywhere text-muted ${searching ? "line-clamp-3" : "line-clamp-2"}`}>{highlight(snippet)}</span>}
              <span className="flex items-center gap-2 pt-1 text-xs text-muted">
                {note.sample && <span className="shrink-0 rounded bg-surface-2 px-1">{journal.sample}</span>}
                <time dateTime={stamp} className="shrink-0">{date.format(new Date(stamp))}</time>
                {note.folderId && <span className="flex min-w-0 items-center gap-1">
                  <Folder size={13} className="shrink-0" /><span className="truncate">{folders.get(note.folderId)}</span>
                </span>}
                {!!note.tagIds.length && <span className="truncate text-accent">{note.tagIds.map(id => "#" + tags.get(id)).join(" ")}</span>}
              </span>
            </button>
          </NoteRow>;
        })}
      </ul>}
    {hits.length < total &&
      <button className="button mt-2 w-full" type="button" disabled={pending}
        onClick={searching ? () => setOffset(hits.length) : onMore}>{journal.more}</button>}
  </section>;
}
