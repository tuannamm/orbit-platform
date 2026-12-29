"use client";

import { loadLinks, loadNote, loadPage } from "@/app/notes/actions";
import { useRouter } from "next/navigation";
import { drainNote } from "@/lib/notes-autosave";
import { Backlinks, NotesGraph } from "./notes-links";
import { NotesSearch } from "./notes-search";
import { NotesEditor } from "./notes-editor";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ChevronLeft, Files, Folders, Plus, Trash2 } from "lucide-react";
import { useMessages } from "@/lib/i18n/provider";
import type { Note, NotesChange, NotesData, NotesFilter, NotesResult } from "@/lib/notes-types";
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
  const { notes: m, launcher, errors } = useMessages();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<NotesFilter>({ kind: "all" });
  const [listKey, resetList] = useState(0);
  const [mobile, setMobile] = useState<"list" | "organize" | "edit">("list");
  const [current, setCurrent] = useState<Note | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [relations, setRelations] = useState<{ id: string; links: Awaited<ReturnType<typeof loadLinks>> }>();
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState<Note | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const [editorKey, resetEditor] = useState(0);
  const [status, setStatus] = useState<"saved" | "saving" | "unsaved" | null>(null);
  const savedNoteId = useRef("");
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
  // Text-only edits should not rescan all notes for backlinks.
  const outgoingIds = useMemo(() => {
    const ids = new Set<string>();
    function collect(node: Note["document"]) {
      if (node?.type === "wikiLink" && node.attrs) ids.add(node.attrs.id);
      node?.content?.forEach(collect);
    }
    collect(current?.document);
    return [...ids].join(":");
  }, [current]);
  const savedId = current?.id;
  const links = relations?.id === savedId ? relations?.links : undefined;
  useEffect(() => {
    if (!savedId) return;
    let stale = false;
    loadLinks(account, savedId).catch(() => null).then(links => {
      if (!stale) setRelations({ id: savedId, links });
    });
    return () => { stale = true; };
  }, [account, savedId, outgoingIds, retry, editorKey]);

  const linkProps = { title: note.title, pending, onNavigate: (id: string) => {
    if (id !== note.id) void select(id, undefined, "follow");
  } };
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
      savedNoteId.current = saved.id;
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

  async function select(id: string | null, next?: NotesFilter, navigation?: "follow" | "back") {
    if (!await leave()) return;
    setError("");
    setStatus(null);
    setLoadError(false);
    setPending(true);
    try {
      const item = id ? await loadNote(account, id) : null;
      if (id && !item) {
        if (navigation === "back") setTrail([]);
        return navigation ? setError(m.unavailable) : setLoadError(true);
      }
      if (next) {
        const page = await loadPage(account, { filter: next, offset: 0 });
        if (!page) return setLoadError(true);
        setData(prev => ({ ...prev, notes: page.notes, total: page.total }));
        setFilter(next);
        resetList(key => key + 1);
      }
      if (id === "") resetList(key => key + 1);
      const from = savedNoteId.current;
      setTrail(navigation === "back" ? trail.slice(0, -1) :
        navigation === "follow" && from ? [...trail, from] : []);
      savedNoteId.current = item?.id ?? "";
      setCurrent(item);
      title.current?.form?.scrollTo(0, 0);
    } catch { setLoadError(true); return; }
    finally { setPending(false); }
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
        setTrail([]);
        savedNoteId.current = "";
        setCurrent(null);
        if (input.kind !== "deleteNote") resetList(key => key + 1);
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
      <button type="button" disabled={pending} aria-label={m.newNote} onClick={() => select("")}
        className={`button button-primary z-10 max-lg:fixed max-lg:right-5 max-lg:bottom-[calc(5rem+env(safe-area-inset-bottom))] max-lg:size-11 max-lg:rounded-full max-lg:p-0 max-lg:opacity-65 max-lg:shadow-md hover:opacity-100 focus:opacity-100 active:opacity-100 ${mobile !== "list" ? "max-lg:hidden" : ""}`}>
        <Plus size={20} /><span className="hidden lg:inline">{m.newNote}</span>
      </button>
    </header>
    {loadError && <p role="alert" className="text-sm text-danger">{errors.load}</p>}

    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-3 py-3 lg:grid-cols-[14rem_minmax(16rem,1fr)_minmax(0,1.9fr)]">
      <aside className={`min-w-0 overflow-y-auto p-3 ${mobile !== "organize" ? "max-lg:hidden" : ""}`}>
        <NotesOrganizer data={data} filter={filter} pending={pending || dirty}
          onChange={change} onFilter={next => select(null, next)} />
      </aside>

      <div className={mobile === "list" ? "contents" : "hidden lg:contents"}>
        <NotesSearch key={listKey} account={account} data={data} pending={pending} selectedId={note.id}
          heading={heading} onSelect={select} onMore={more} />
      </div>

      <form className={`flex [--notes-toolbar-top:61px] min-w-0 flex-col overflow-y-auto rounded-xl border border-line bg-surface px-3 sm:px-5 ${mobile !== "edit" ? "max-lg:hidden" : ""}`}
        onSubmit={event => { event.preventDefault(); void save(); }}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            void save();
          }
        }}>
        <div className="sticky top-0 z-20 flex h-[61px] shrink-0 items-center gap-2 border-b border-line bg-surface py-2">
          <button type="button" aria-label={m.back} disabled={pending} className={`row-toggle -ml-2 ${trail.length ? "" : "lg:hidden"}`}
            onClick={() => select(trail.at(-1) ?? null, undefined, "back")}><ChevronLeft size={20} /></button>
          {note.id && <button type="button" aria-label={m.remove} disabled={pending || status === "saving"} onClick={remove} className="row-toggle hover:text-danger"><Trash2 size={18}/></button>}
          {links && <NotesGraph {...linkProps} links={links} />}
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
        <NotesEditor key={editorKey} account={account} noteId={note.id} onNavigate={linkProps.onNavigate} body={note.body} document={note.document ?? null} disabled={pending}
          onChange={(body, document) => edit({ body, document })} />
        {links && <Backlinks {...linkProps} links={links} />}
        {links === null && <button type="button" className="button my-2" onClick={() => setRetry(n => n + 1)}>
          {errors.load} {m.retry}
        </button>}
      </form>
    </div>

    {mobile !== "edit" && <nav aria-label="Orbit Notes" className="grid grid-cols-2 border-t border-line lg:hidden">
      {([["list", Files, m.notes], ["organize", Folders, m.organize]] as const)
        .map(([view, Icon, label]) => <button key={view} type="button" disabled={pending}
          aria-pressed={mobile === view}
          className="flex min-h-14 items-center justify-center gap-1 text-xs text-muted aria-pressed:font-semibold aria-pressed:text-accent min-[380px]:gap-2 min-[380px]:text-sm"
          onClick={() => setMobile(view)}>
          <Icon size={18} />{label}
        </button>)}
    </nav>}
  </div>;
}
