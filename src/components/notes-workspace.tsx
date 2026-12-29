"use client";

import { loadNote, loadPage } from "@/app/notes/actions";
import { useRouter } from "next/navigation";
import { drainNote } from "@/lib/notes-autosave";
import { NotesSearch } from "./notes-search";
import { NotesEditor } from "./notes-editor";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { ChevronLeft, Files, Folder, Folders, Plus, Search, Trash2 } from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import type { Note, NotesChange, NotesData, NotesFilter, NotesResult } from "@/lib/notes-types";
import { EmptyState } from "./empty-state";
import { NotesOrganizer, folderTree } from "./notes-organizer";
import { OrbitBrand } from "./orbit-brand";

function matches(note: Note, filter: NotesFilter) {
  switch (filter.kind) {
    case "all": return true;
    case "inbox": return !note.folderId;
    case "folder": return note.folderId === filter.id;
    case "tag": return note.tagIds.includes(filter.id);
  }
}

export function NotesWorkspace({ initial, changeAction, account }: {
  account: string;
  initial: NotesData;
  changeAction: (change: NotesChange) => Promise<NotesResult>;
}) {
  const { notes: m, launcher, journal, errors } = useMessages();
  const locale = useLocale();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<NotesFilter>({ kind: "all" });
  const [searching, setSearching] = useState(false);
  const [mobile, setMobile] = useState<"list" | "organize" | "edit">("list");
  const [current, setCurrent] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState<Note | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const [editorKey, resetEditor] = useState(0);
  const [status, setStatus] = useState<"saved" | "saving" | "unsaved" | null>(null);
  const latest = useRef<Note | null>(null);
  const flight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const limit = useRef<number | undefined>(undefined);
  const title = useRef<HTMLInputElement>(null);
  const folders = folderTree(data.folders);
  const tags = new Map(data.tags.map(t => [t.id, t.name]));
  const heading = filter.kind === "folder" ? folders.find(f => f.id === filter.id)?.path :
    filter.kind === "tag" ? "#" + tags.get(filter.id) : m[filter.kind];
  const notes = data.notes.filter(note => matches(note, filter));
  const original: Note = current ?? {
    id: "", revision: 0, title: "", body: "", updatedAt: "",
    folderId: filter.kind === "folder" ? filter.id : null,
    tagIds: filter.kind === "tag" ? [filter.id] : [],
  };
  const note = draft ?? original;
  const dirty = !!draft;
  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    window.clearTimeout(limit.current);
    limit.current = undefined;
    if (flight.current) return flight.current;
    if (!latest.current) return Promise.resolve(true);
    setStatus("saving");
    flight.current = drainNote(latest, changeAction, saved => {
      setData(prev => {
        const rows = prev.notes.filter(n => n.id !== saved.id);
        const added = saved.revision === 1;
        const movedOut = !matches(saved, filter);
        const wasListed = rows.length !== prev.notes.length;
        const preview = { ...saved, document: undefined, body: saved.body.slice(0, 240) };
        return { ...prev, notes: movedOut ? rows : [preview, ...rows],
          total: (prev.total ?? prev.notes.length) + Number(added && !movedOut) - Number(wasListed && movedOut) };
      });
      setDraft(latest.current);
      setCurrent(saved);
    }).catch(() => "failed" as const).then(problem => {
      flight.current = null;
      setStatus(problem ? "unsaved" : "saved");
      setError(problem ? m.errors[problem] : "");
      return !problem;
    });
    return flight.current;
  }, [changeAction, m, filter]);

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (latest.current || flight.current) event.preventDefault();
    }
    function background() {
      if (document.hidden) void save();
    }
    document.addEventListener("visibilitychange", background);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("visibilitychange", background);
      window.removeEventListener("beforeunload", warn);
      void save();
    };
  }, [save]);

  async function leave() {
    if (pending) return false;
    if (!latest.current && !flight.current) return true;
    if (latest.current && !flight.current && !latest.current.id && !latest.current.body.trim() && !latest.current.title.trim()) {
      latest.current = null;
      setDraft(null);
      return true;
    }
    setPending(true);
    const ok = await save();
    setPending(false);
    if (!ok && !window.confirm(m.discard)) return false;
    latest.current = null;
    setDraft(null);
    return true;
  }

  async function openSearch() {
    if (pending) return;
    if (mobile === "edit" && window.matchMedia("(width < 64rem)").matches) {
      if (!await leave()) return;
      resetEditor(key => key + 1);
    }
    setMobile("list");
    setSearching(true);
    requestAnimationFrame(() => document.getElementById("notes-search")?.focus());
  }

  const searchShortcut = useEffectEvent(() => { void openSearch(); });
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.isComposing ||
          document.querySelector("dialog[open]")) return;
      event.preventDefault();
      searchShortcut();
    }
    document.addEventListener("keydown", shortcut, true);
    return () => document.removeEventListener("keydown", shortcut, true);
  }, []);

  async function more() {
    setPending(true);
    setLoadError(false);
    try {
      const page = await loadPage(account, { filter, offset: notes.length });
      if (!page) return setLoadError(true);
      setData(prev => ({ ...prev, total: page.total, notes: [...prev.notes, ...page.notes.filter(n => !prev.notes.some(old => old.id === n.id))] }));
    } catch { setLoadError(true); }
    finally { setPending(false); }
  }

  async function select(id: string | null, next?: NotesFilter, keepSearch = false) {
    if (!await leave()) return;
    setError("");
    setStatus(null);
    setLoadError(false);
    setPending(true);
    try {
      const item = id ? await loadNote(account, id) : null;
      if (id && !item) return setLoadError(true);
      if (next) {
        const page = await loadPage(account, { filter: next, offset: 0 });
        if (!page) return setLoadError(true);
        setData(prev => ({ ...prev, notes: page.notes, total: page.total }));
        setFilter(next);
      }
      setCurrent(item);
    } catch { setLoadError(true); return; }
    finally { setPending(false); }
    if (!keepSearch) setSearching(false);
    resetEditor(key => key + 1);
    setMobile(id === null ? "list" : "edit");
    if (id === "") requestAnimationFrame(() => title.current?.focus());
  }

  async function change(input: NotesChange): Promise<NotesResult> {
    setPending(true);
    try {
      const result = await changeAction(input);
      if ("data" in result) {
        setData(result.data);
        setStatus(null);
        resetEditor(key => key + 1);
        setFilter({ kind: "all" });
        setCurrent(null);
        if (input.kind === "clearSamples") setMobile("list");
      }
      return result;
    } catch {
      return { error: "failed" };
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (pending || flight.current || !window.confirm(m.confirmDelete)) return;
    window.clearTimeout(timer.current);
    window.clearTimeout(limit.current);
    limit.current = undefined;
    const result = await change({ kind: "deleteNote", id: note.id, revision: note.revision });
    if ("error" in result) return setError(m.errors[result.error]);
    latest.current = null;
    setDraft(null);
    setError("");
    setMobile("list");
  }

  function edit(patch: Partial<Note>) {
    const next = { ...(latest.current ?? note), ...patch };
    latest.current = next;
    setDraft(next);
    setError("");
    if (flight.current) return;
    setStatus("unsaved");
    window.clearTimeout(timer.current);
    if (!next.title.trim() && !next.body.trim()) {
      window.clearTimeout(limit.current);
      limit.current = undefined;
      return;
    }
    timer.current = window.setTimeout(save, 700);
    limit.current ??= window.setTimeout(save, 4000);
  }

  const date = new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-GB", {
    day: "numeric", month: "short", timeZone: "Asia/Ho_Chi_Minh",
  });

  return <div className="flex h-dvh flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
    <header className="flex min-h-16 items-center justify-between border-b border-line">
      <h1><OrbitBrand app="Notes" label={launcher.apps} onHome={event => {
        event.preventDefault();
        void select(null, { kind: "all" });
      }} onNavigate={event => {
        if (pending || dirty || flight.current) {
          event.preventDefault();
          void leave().then(ok => { if (ok) router.push("/"); });
        }
      }} /></h1>
      <button type="button" className="button ml-auto mr-2 gap-2 text-muted max-lg:hidden" onClick={openSearch}
        aria-pressed={searching} disabled={pending} aria-keyshortcuts="Meta+k Control+k">
        <Search size={17} />{m.search}
      </button>
      <button type="button" disabled={pending} aria-label={m.newNote} onClick={() => select("")}
        className={`button button-primary z-10 max-lg:fixed max-lg:right-5 max-lg:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-lg:size-11 max-lg:rounded-full max-lg:p-0 max-lg:opacity-65 max-lg:shadow-md hover:opacity-100 focus:opacity-100 active:opacity-100 ${mobile !== "list" || searching ? "max-lg:hidden" : ""}`}>
        <Plus size={20} /><span className="hidden lg:inline">{m.newNote}</span>
      </button>
    </header>
    {loadError && <p role="alert" className="text-sm text-danger">{errors.load}</p>}

    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-3 py-3 lg:grid-cols-[14rem_minmax(16rem,1fr)_minmax(0,1.9fr)]">
      <aside className={`min-w-0 overflow-y-auto p-3 ${mobile !== "organize" ? "max-lg:hidden" : ""}`}>
        <NotesOrganizer data={data} filter={filter} pending={pending || dirty}
          onChange={change} onFilter={next => select(null, next)} />
      </aside>

      {searching ? (
        <div className={mobile === "list" ? "contents" : "hidden lg:contents"}>
          <NotesSearch account={account} data={data} pending={pending} selectedId={note.id}
            onSelect={id => select(id, filter.kind === "all" ? undefined : { kind: "all" }, true)} onClose={() => setSearching(false)} />
        </div>
      ) : (
        <section aria-label={heading} className={`min-w-0 overflow-y-auto max-lg:pb-20 lg:border-x lg:border-line lg:px-3 ${mobile !== "list" ? "max-lg:hidden" : ""}`}>
          <div className="sticky top-0 flex min-h-11 items-center justify-between gap-2 bg-bg">
            <h2 className="truncate font-semibold" title={heading}>{heading}</h2>
            <span className="text-sm text-muted tabular-nums">{data.total ?? notes.length}</span>
          </div>
          {!notes.length ? <EmptyState label={m.empty} /> :
          <ul key={heading} className="divide-y divide-line max-lg:overflow-hidden max-lg:rounded-xl max-lg:border max-lg:border-line max-lg:bg-surface">
            {notes.map(row => <li key={row.id}>
              <button type="button" disabled={pending} aria-current={row.id === note.id || undefined}
                onClick={() => select(row.id)}
                className="block w-full cursor-pointer space-y-1 px-3 py-3 text-left outline-offset-[-2px] hover:bg-surface-2 lg:my-1 lg:rounded-xl lg:aria-current:bg-cat-orange-soft">
                <span className="block truncate font-semibold">{row.title || m.untitled}</span>
                {row.body && <span className="line-clamp-2 text-sm wrap-anywhere text-muted">{row.body.slice(0, 240)}</span>}
                <span className="flex items-center gap-2 pt-1 text-xs text-muted">
                  {row.sample && <span className="shrink-0 rounded bg-surface-2 px-1">{journal.sample}</span>}
                  <time dateTime={row.updatedAt} className="shrink-0">{date.format(new Date(row.updatedAt))}</time>
                  {row.folderId && <span className="flex min-w-0 items-center gap-1">
                    <Folder size={13} className="shrink-0" /><span className="truncate">{folders.find(f => f.id === row.folderId)?.name}</span>
                  </span>}
                  {!!row.tagIds.length && <span className="truncate text-accent">{row.tagIds.map(id => "#" + tags.get(id)).join(" ")}</span>}
                </span>
              </button>
            </li>)}
          </ul>}
          {notes.length < (data.total ?? 0) && <button type="button" className="button mt-2 w-full" disabled={pending} onClick={more}>{journal.more}</button>}
        </section>
      )}

      <form className={`flex [--notes-toolbar-top:61px] min-w-0 flex-col overflow-y-auto rounded-xl border border-line bg-surface px-3 sm:px-5 ${mobile !== "edit" ? "max-lg:hidden" : ""}`}
        onSubmit={event => { event.preventDefault(); void save(); }}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            void save();
          }
        }}>
        <div className="sticky top-0 z-20 flex h-[61px] shrink-0 items-center gap-2 border-b border-line bg-surface py-2">
          <button type="button" aria-label={m.back} disabled={pending} className="row-toggle -ml-2 lg:hidden" onClick={() => select(null, undefined, searching)}><ChevronLeft size={20} /></button>
          {note.id && <button type="button" aria-label={m.remove} disabled={pending || status === "saving"} onClick={remove} className="row-toggle hover:text-danger"><Trash2 size={18}/></button>}
          <span role="status" className="ml-auto text-xs text-muted">{status && m[status]}</span>
          {error && dirty && <button className="button button-primary" disabled={pending || status === "saving"}>{m.retry}</button>}
        </div>
        {error && <p role="alert" className="pt-3 text-sm text-danger">{error}</p>}
        <input ref={title} data-item-title aria-label={m.title} placeholder={m.title} value={note.title} maxLength={200} disabled={pending}
          className="my-3 min-h-11 w-full rounded-md text-xl font-semibold tracking-tight placeholder:text-muted focus-visible:outline-offset-0 sm:text-2xl"
          onChange={event => edit({ title: event.target.value })} />
        {!!folders.length && <select aria-label={m.folder} className="field mb-2" disabled={pending}
          value={note.folderId ?? ""} onChange={event => edit({ folderId: event.target.value || null })}>
          <option value="">{m.inbox}</option>
          {folders.map(f => <option key={f.id} value={f.id}>{f.path}</option>)}
        </select>}
        {!!data.tags.length && <div role="group" aria-label={m.tags} className="flex shrink-0 gap-1 overflow-x-auto py-1">
          {data.tags.map(tag => {
            const active = note.tagIds.includes(tag.id);
            return <button key={tag.id} type="button" disabled={pending || (!active && note.tagIds.length >= 100)} aria-pressed={active}
              className="min-h-10 shrink-0 cursor-pointer rounded-lg px-2 text-sm text-muted outline-offset-[-2px] hover:bg-surface-2 aria-pressed:bg-cat-orange-soft aria-pressed:text-accent"
              onClick={() => edit({ tagIds: active ? note.tagIds.filter(id => id !== tag.id) : [...note.tagIds, tag.id] })}>
              #{tag.name}
            </button>;
          })}
        </div>}
        <NotesEditor key={editorKey} body={note.body} document={note.document ?? null} disabled={pending}
          onChange={(body, document) => edit({ body, document })} />
      </form>
    </div>

    {mobile !== "edit" && <nav aria-label="Orbit Notes" className="grid grid-cols-3 border-t border-line lg:hidden">
      {([["list", Files, m.notes], ["organize", Folders, m.organize], ["search", Search, m.search]] as const)
        .map(([view, Icon, label]) => <button key={view} type="button" disabled={pending}
          aria-pressed={searching ? view === "search" : mobile === view}
          className="flex min-h-14 items-center justify-center gap-1 text-xs text-muted aria-pressed:font-semibold aria-pressed:text-accent min-[380px]:gap-2 min-[380px]:text-sm"
          onClick={() => {
            if (view === "search") void openSearch();
            else { setSearching(false); setMobile(view); }
          }}>
          <Icon size={18} />{label}
        </button>)}
    </nav>}
  </div>;
}
