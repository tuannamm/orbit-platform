"use client";

import { useEffect, useRef, useState } from "react";
import { FolderOpen, Ellipsis, Files, Folder, Hash, Inbox, Plus, Trash2 } from "lucide-react";
import type { Reorder, Source, StartMove } from "./notes-drag";
import { useMessages } from "@/lib/i18n/provider";
import type { NoteFolder, NotesChange, NotesData, NotesFilter, NotesResult } from "@/lib/notes-types";

export function folderTree(folders: NoteFolder[], exclude?: string, collapsed?: Set<string>) {
  const children = new Map<string | null, NoteFolder[]>();
  for (const folder of folders) {
    if (folder.id === exclude) continue;
    const siblings = children.get(folder.parentId) ?? [];
    siblings.push(folder);
    children.set(folder.parentId, siblings);
  }
  const rows: (NoteFolder & { depth: number; path: string })[] = [];
  function visit(parent: string | null, depth: number, prefix: string) {
    for (const folder of children.get(parent) ?? []) {
      const path = prefix + folder.name;
      rows.push({ ...folder, depth, path });
      if (!collapsed?.has(folder.id)) visit(folder.id, depth + 1, path + " / ");
    }
  }
  visit(null, 0, "");
  return rows;
}

type Editor = { kind: "folder" | "tag"; id?: string; name: string; parentId?: string | null };

export function NotesOrganizer({ data, filter, onFilter, onChange, pending, moving, startMove, reorder }: {
  reorder: Reorder; moving?: Source; startMove: StartMove; data: NotesData; filter: NotesFilter; onFilter: (filter: NotesFilter) => void;
  onChange: (change: NotesChange) => Promise<NotesResult>; pending: boolean;
}) {
  const m = useMessages().notes;
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const parents = new Set(data.folders.map(f => f.parentId));
  function toggle(id: string) {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (editor) dialog.current?.showModal();
  }, [editor]);

  function open(item: Editor) {
    setError("");
    setDeleting(false);
    setEditor(item);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || pending) return;
    const { id, kind } = editor;
    const values = new FormData(event.currentTarget);
    const name = String(values.get("name") ?? "").trim();
    const parentId = String(values.get("parent") ?? "") || null;
    setError("");
    const result = await onChange(deleting && id
      ? { kind: kind === "folder" ? "deleteFolder" : "deleteTag", id }
      : kind === "folder" ? { kind, id, name, parentId } : { kind, id, name });
    if ("error" in result) setError(m.errors[result.error]);
    else {
      if (kind === "folder" && !deleting && parentId && collapsed.has(parentId)) toggle(parentId);
      dialog.current?.close();
    }
  }

  const movingFolder = moving && "parentId" in moving ? moving : null;
  const allowed = movingFolder && new Set(folderTree(data.folders, movingFolder.id).map(f => f.id));
  const row = "select-none [-webkit-touch-callout:none] data-over:ring-2 data-over:ring-cat-orange data-over:bg-cat-orange-soft flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-sm enabled:hover:bg-surface-2 disabled:cursor-default disabled:opacity-60 aria-pressed:bg-cat-orange-soft aria-pressed:font-medium aria-pressed:text-cat-orange";
  const title = editor?.kind === "folder"
    ? deleting ? m.confirmFolder : editor.id ? m.editFolder : m.newFolder
    : deleting ? m.confirmTag : editor?.id ? m.editTag : m.newTag;

  return <>
    {(["all", "inbox"] as const).map(kind => {
      const Icon = kind === "all" ? Files : Inbox;
      return <button data-drop={kind === (movingFolder ? "all" : "inbox") ? "" : undefined} key={kind} type="button" className={row + " w-full"} aria-pressed={filter.kind === kind}
        disabled={pending} onClick={() => onFilter({ kind })}>
        <Icon size={17} aria-hidden="true" />{movingFolder && kind === "all" ? m.root : m[kind]}
      </button>;
    })}
    {(["folder", "tag"] as const).map(kind => {
      const folder = kind === "folder";
      const Icon = folder ? Folder : Hash;
      const add = folder ? m.newFolder : m.newTag;
      const edit = folder ? m.editFolder : m.editTag;
      const items = folder ? folderTree(data.folders, undefined, collapsed) : data.tags.map(tag => ({ ...tag, path: tag.name, depth: 0, parentId: null }));
      return <section key={kind} className="mt-3 border-t border-line pt-1">
        <div className="flex items-center justify-between pl-2">
          <h2 className="text-sm font-semibold text-muted">{folder ? m.folders : m.tags}</h2>
          <button type="button" className="row-toggle" disabled={pending} title={add} aria-label={add}
            onClick={() => open({ kind, name: "", parentId: folder && filter.kind === "folder" ? filter.id : null })}>
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
        {items.map(item => {
          const source = folder ? item : undefined;
          const branch = folder && parents.has(item.id);
          const canDrop = folder && (!allowed || allowed.has(item.id));
          const sibling = canDrop && movingFolder?.parentId === item.parentId;
          return <div key={item.id} data-drop={canDrop ? item.id : undefined} data-sibling={sibling ? item.id : undefined}
            style={{ marginLeft: Math.min(item.depth, 5) * 14 }}
            className="relative flex items-center rounded-lg [&[data-over='']]:ring-2 [&[data-over='']]:ring-cat-orange [&[data-over='']]:bg-cat-orange-soft data-[over=before]:shadow-[inset_0_3px_var(--accent)] data-[over=after]:shadow-[inset_0_-3px_var(--accent)]">
            {branch && <button type="button" aria-expanded={!collapsed.has(item.id)}
              aria-label={(collapsed.has(item.id) ? m.expandFolder : m.collapseFolder) + " · " + item.path}
              className="grid h-11 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface-2 aria-expanded:text-accent"
              onClick={() => toggle(item.id)}>
              {collapsed.has(item.id) ? <Folder size={16} aria-hidden="true" /> : <FolderOpen size={17} aria-hidden="true" />}
            </button>}
            <button type="button" className={row + (branch ? " pl-0" : "")} title={item.path} aria-label={item.path} disabled={pending}
              onPointerDown={e => source && startMove(e, source)} onContextMenu={e => { if (source) e.preventDefault(); }}
              onKeyDown={e => {
                if (!folder || !e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
                e.preventDefault();
                const siblings = items.filter(f => f.parentId === item.parentId);
                const down = e.key === "ArrowDown";
                const target = siblings[siblings.indexOf(item) + (down ? 1 : -1)];
                if (target) reorder(item.id, target.id, down, true);
              }}
              aria-pressed={filter.kind === kind && filter.id === item.id} onClick={() => onFilter({ kind, id: item.id })}>
              {!branch && <Icon size={16} className="shrink-0 text-muted" aria-hidden="true" />}
              <span className="truncate">{item.name}</span>
            </button>
            <button type="button" disabled={pending} className="row-toggle" aria-label={edit + " · " + item.path}
              onClick={() => open({ ...item, kind })}>
              <Ellipsis size={17} aria-hidden="true" />
            </button>
          </div>;
        })}
      </section>;
    })}
    {data.hasSamples && <button type="button" disabled={pending} className="mt-4 flex min-h-11 items-center gap-2 px-2 text-sm text-muted hover:text-danger"
      onClick={async () => {
        if (!window.confirm(m.confirmSamples)) return;
        const result = await onChange({ kind: "clearSamples" });
        if ("error" in result) window.alert(m.errors[result.error]);
      }}>
      <Trash2 size={16} aria-hidden="true" />{m.clearSamples}
    </button>}
    <dialog ref={dialog} aria-label={title} onCancel={e => { if (pending) e.preventDefault(); }} onClose={() => setEditor(null)}
      className="m-auto max-h-[90dvh] w-[min(24rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-surface p-4 text-ink backdrop:bg-black/50">
      {editor && <form onSubmit={submit} className="space-y-4">
        <h2 className="font-semibold" aria-live="polite">{title}</h2>
        {deleting ? <p className="wrap-anywhere text-sm text-muted">{editor.name}</p> : <>
          <label className="block space-y-1 text-sm text-muted">{m.name}
            <input name="name" className="field" required maxLength={60} defaultValue={editor.name} disabled={pending} />
          </label>
          {editor.kind === "folder" && <label className="block space-y-1 text-sm text-muted">{m.parent}
            <select name="parent" className="field" defaultValue={editor.parentId ?? ""} disabled={pending}>
              <option value="">{m.root}</option>
              {folderTree(data.folders, editor.id).map(folder => <option key={folder.id} value={folder.id}>{folder.path}</option>)}
            </select>
          </label>}
        </>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          {editor.id && !deleting && <button type="button" className="row-toggle text-danger" aria-label={m.delete} disabled={pending}
            onClick={() => { setError(""); setDeleting(true); }}>
            <Trash2 size={18} aria-hidden="true" />
          </button>}
          <button type="button" className="button" disabled={pending} onClick={() => dialog.current?.close()}>{m.cancel}</button>
          <button type="submit" className={deleting ? "button button-danger flex-1" : "button button-primary flex-1"} disabled={pending}>
            {deleting ? m.delete : m.save}
          </button>
        </div>
      </form>}
    </dialog>
  </>;
}
