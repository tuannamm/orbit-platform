"use client";

import { loadLinks, loadNote, loadPage } from "@/app/notes/actions";
import { useRouter } from "next/navigation";
import { drainNote } from "@/lib/notes-autosave";
import { Backlinks, NotesGraph } from "./notes-links";
import { NotesSearch } from "./notes-search";
import { NotesEditor } from "./notes-editor";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { reorderNotes } from "@/lib/note-order";
import { useNotesDrag } from "./notes-drag";
import { Folder, ChevronDown, ChevronRight, ChevronLeft, Files, Folders, Plus, Tags, X, Check, LoaderCircle } from "lucide-react";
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

export function NotesWorkspace({ initial, selected, changeAction, account }: {
  selected: Note | null;
  account: string;
  initial: NotesData;
  changeAction: (change: NotesChange) => Promise<NotesResult>;
}) {
  const { notes: m, launcher, errors } = useMessages();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<NotesFilter>({ kind: "all" });
  const [listKey, resetList] = useState(0);
  const [mobile, setMobile] = useState<"list" | "organize" | "edit">(selected ? "edit" : "list");
  const [current, setCurrent] = useState<Note | null>(selected);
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
  const savedNote = useRef<Note | null>(selected);
  const tagDialog = useRef<HTMLDialogElement>(null);
  const [actionError, setActionError] = useState("");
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
  const location = folders.find(f => f.id === note.folderId);
  const parent = folders.find(f => f.id === location?.parentId);
  async function reorder(id: string, target: string, after: boolean, folder = false) {
    if (pending || dirty || flight.current) return;
    const ordered = folder ? reorderNotes(data.folders, id, target, after) : reorderNotes(data.notes, id, target, after);
    if (!ordered) return;
    setActionError("");
    setPending(true);
    setData({ ...data, [folder ? "folders" : "notes"]: ordered });
    try {
      const result = await changeAction({ kind: folder ? "reorderFolder" : "reorderNote", id, target, after });
      if ("error" in result) {
        setData(data);
        setActionError(m.errors[result.error]);
      }
    } catch {
      setData(data);
      setActionError(m.errors.failed);
    } finally {
      setPending(false);
    }
  }

  const { start, drag, preview } = useNotesDrag(reorder, async (source, destination) => {
    if (pending || dirty || flight.current) return;
    const isNote = "revision" in source;
    if ((isNote ? source.folderId : source.parentId) === destination) return;
    setActionError("");
    setPending(true);
    try {
      const result = await changeAction(isNote
        ? { kind: "moveNote", id: source.id, revision: source.revision, folderId: destination }
        : { kind: "moveFolder", id: source.id, parentId: destination });
      if ("error" in result) return setActionError(m.errors[result.error]);
      if (!("data" in result)) return;
      if (!isNote) {
        setData(prev => ({ ...prev, folders: result.data.folders }));
        return;
      }
      const moved = { ...source, revision: source.revision + 1, folderId: destination, sample: false };
      if (savedNote.current?.id === source.id) {
        savedNote.current = { ...savedNote.current, revision: moved.revision, folderId: destination, sample: false };
        setCurrent(savedNote.current);
      }
      setData(prev => {
        const rows = prev.notes.map(row => row.id === moved.id ? moved : row).filter(row => matches(row, filter));
        const added = !matches(source, filter) && matches(moved, filter);
        return { ...prev, notes: added ? [moved, ...rows] : rows, hasSamples: result.data.hasSamples,
          total: (prev.total ?? prev.notes.length) + Number(matches(moved, filter)) - Number(matches(source, filter)) };
      });
    } catch {
      setActionError(m.errors.failed);
    } finally {
      setPending(false);
    }
  });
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
        return { ...prev, notes: movedOut ? rows : wasListed ? prev.notes.map(row => row.id === saved.id ? preview : row) : [preview, ...rows],
          total: (prev.total ?? prev.notes.length) + Number(added && !movedOut) - Number(wasListed && movedOut) };
      });
      setDraft(latest.current);
      savedNote.current = saved;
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
    setActionError("");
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
      const from = savedNote.current?.id;
      setTrail(navigation === "back" ? trail.slice(0, -1) :
        navigation === "follow" && from ? [...trail, from] : []);
      savedNote.current = item;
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
        savedNote.current = null;
        setCurrent(null);
        resetList(key => key + 1);
        if (input.kind === "clearSamples") setMobile("list");
      }
      return result;
    } catch {
      return { error: "failed" };
    } finally {
      setPending(false);
    }
  }

  async function remove(target: Note) {
    if (pending || !window.confirm(m.confirmDelete + "\n" + (target.title || m.untitled))) return;
    setActionError("");
    setPending(true);
    try {
      const active = target.id === savedNote.current?.id;
      if (active && !await save()) return;
      const revision = active && savedNote.current ? savedNote.current.revision : target.revision;
      const result = await changeAction({ kind: "deleteNote", id: target.id, revision });
      if ("error" in result) return setActionError(m.errors[result.error]);
      if (!("data" in result)) return setActionError(m.errors.failed);
      setData(prev => ({
        ...prev, hasSamples: result.data.hasSamples,
        notes: prev.notes.filter(row => row.id !== target.id),
        total: (prev.total ?? prev.notes.length) - Number(matches(target, filter)),
      }));
      setTrail(prev => prev.filter(id => id !== target.id));
      if (active) {
        savedNote.current = null;
        setCurrent(null);
        setStatus(null);
        setError("");
        setTrail([]);
        resetEditor(key => key + 1);
        setMobile("list");
      } else if (savedNote.current) setRetry(n => n + 1);
    } catch {
      setActionError(m.errors.failed);
    } finally {
      setPending(false);
    }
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
    <header className={`flex min-h-16 items-center justify-between border-b border-line ${mobile === "edit" ? "max-lg:hidden" : ""}`}>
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
    {actionError && <p role="alert" className="text-sm text-danger">{actionError}</p>}
    {loadError && <p role="alert" className="text-sm text-danger">{errors.load}</p>}

    <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-3 py-3 lg:grid-cols-[clamp(17rem,21vw,20rem)_minmax(16rem,1fr)_minmax(0,1.9fr)]">
      {preview}
      <aside className={`min-w-0 overflow-y-auto p-3 ${mobile === "organize" ? "" : drag?.folders
        ? "max-lg:fixed max-lg:inset-x-2 max-lg:z-40 max-lg:h-[45dvh] max-lg:rounded-2xl max-lg:border max-lg:border-line max-lg:bg-surface max-lg:shadow-xl max-lg:bottom-16"
        : "max-lg:hidden"}`}>
        <NotesOrganizer reorder={reorder} moving={drag?.source} startMove={start} data={data} filter={filter} pending={pending || dirty}
          onChange={change} onFilter={next => select(null, next)} />
      </aside>

      <div className={mobile === "list" ? "contents" : "hidden lg:contents"}>
        <NotesSearch reorder={reorder} startMove={dirty ? () => {} : start} key={listKey} account={account} data={data} pending={pending} selectedId={note.id}
          heading={heading} onSelect={select} onRemove={remove} onMore={more} />
      </div>

      <form className={`notes-form flex max-lg:overflow-clip [container-type:size] [--notes-toolbar-top:61px] min-w-0 flex-col overflow-x-hidden overflow-y-auto overscroll-none scroll-pt-28 rounded-xl border border-line bg-surface px-3 sm:px-5 ${mobile !== "edit" ? "max-lg:hidden" : ""}`}
        onSubmit={event => { event.preventDefault(); void save(); }}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            void save();
          }
        }}>
        <div className="lg:sticky top-0 z-20 flex h-[61px] shrink-0 items-center gap-1 border-b border-line bg-surface py-2">
          <button type="button" aria-label={m.back} disabled={pending} className={`row-toggle -ml-2 ${trail.length ? "" : "lg:hidden"}`}
            onClick={() => select(trail.at(-1) ?? null, undefined, "back")}><ChevronLeft size={20} /></button>
          <input ref={title} data-item-title aria-label={m.title} placeholder={m.title} value={note.title} maxLength={200} disabled={pending}
            className="min-h-11 min-w-0 flex-1 rounded-md text-lg font-semibold tracking-tight text-ellipsis placeholder:text-muted focus:text-clip focus-visible:outline-offset-0 sm:text-2xl"
            onChange={event => edit({ title: event.target.value })} />
          <span role="status" className="grid w-4 shrink-0 place-items-center text-muted" title={status ? m[status] : undefined}>
            {status && <span className="sr-only">{m[status]}</span>}
            {status === "saved" && <Check size={15} className="text-accent" />}
            {status === "saving" && <LoaderCircle size={15} className="motion-safe:animate-spin" />}
            {status === "unsaved" && <span className="block size-1.5 rounded-full bg-accent" />}
          </span>
          {links && <NotesGraph {...linkProps} links={links} />}
        </div>
        {error && <p role="alert" className="pt-3 text-sm text-danger">{error}
          {dirty && <button className="button button-primary" disabled={pending || status === "saving"}>{m.retry}</button>}
        </p>}
        {(!!folders.length || !!data.tags.length) && <div className="flex shrink-0 items-center gap-2 pt-2">
          {!!folders.length && <label title={location?.path ?? m.inbox}
            className="relative flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg px-1.5 text-sm hover:bg-surface-2 focus-within:ring-2 focus-within:ring-accent">
            <Folder size={16} className="shrink-0 text-accent" />
            {parent && <>
              <span className="max-w-[40%] truncate text-muted">{parent.parentId ? "… " : ""}{parent.name}</span>
              <ChevronRight size={13} className="shrink-0 text-muted" />
            </>}
            <span className="truncate font-medium">{location?.name ?? m.inbox}</span>
            <ChevronDown size={14} className="shrink-0 text-muted" />
            <select aria-label={m.folder} className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0" disabled={pending}
              value={note.folderId ?? ""} onChange={event => edit({ folderId: event.target.value || null })}>
              <option value="">{m.inbox}</option>
              {folders.map(f => <option key={f.id} value={f.id}>{f.path}</option>)}
            </select>
          </label>}
          {!!data.tags.length && <button type="button" className="row-toggle ml-auto shrink-0 gap-1.5 text-sm text-muted" title={m.tags}
            aria-label={m.tags} aria-haspopup="dialog" disabled={pending} onClick={() => tagDialog.current?.showModal()}>
            <Tags size={17} />{note.tagIds.length || null}
          </button>}
        </div>}
        <dialog ref={tagDialog} aria-label={m.tags}
          className="m-auto max-h-[70dvh] w-[min(92vw,24rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-4 pb-4 text-ink backdrop:bg-black/50">
          <div className="sticky top-0 flex items-center justify-between bg-bg py-2">
            <h2 className="font-semibold">{m.tags}</h2>
            <button type="button" className="row-toggle" aria-label={m.close} onClick={() => tagDialog.current?.close()}><X size={18}/></button>
          </div>
          {data.tags.map(tag => {
            const active = note.tagIds.includes(tag.id);
            return <button key={tag.id} type="button" disabled={pending || (!active && note.tagIds.length >= 100)} aria-pressed={active}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 text-left text-sm wrap-anywhere text-muted hover:bg-surface-2 aria-pressed:bg-cat-orange-soft aria-pressed:text-accent"
              onClick={() => edit({ tagIds: active ? note.tagIds.filter(id => id !== tag.id) : [...note.tagIds, tag.id] })}>
              #{tag.name}{active && <Check size={16} className="shrink-0" />}
            </button>;
          })}
        </dialog>
        <NotesEditor key={editorKey} account={account} noteId={note.id} onNavigate={linkProps.onNavigate} body={note.body} document={note.document ?? null} disabled={pending}
          onChange={(body, document) => edit({ body, document })}>
          {links && <Backlinks {...linkProps} links={links} />}
          {links === null && <button type="button" className="button my-2" onClick={() => setRetry(n => n + 1)}>
            {errors.load} {m.retry}
          </button>}
        </NotesEditor>
      </form>
    </div>

    {mobile !== "edit" && <nav aria-label="Orbit Notes" className="grid grid-cols-2 border-t border-line lg:hidden">
      {([["list", Files, m.notes], ["organize", Folders, m.organize]] as const)
        .map(([view, Icon, label]) => <button key={view} type="button" disabled={pending}
          data-open-folders={view === "organize" && drag ? "" : undefined}
          aria-pressed={mobile === view}
          className="flex data-open-folders:bg-cat-orange-soft data-open-folders:text-accent min-h-14 items-center justify-center gap-1 text-xs text-muted aria-pressed:font-semibold aria-pressed:text-accent min-[380px]:gap-2 min-[380px]:text-sm"
          onClick={() => setMobile(view)}>
          <Icon size={18} />{label}
        </button>)}
    </nav>}
  </div>;
}
