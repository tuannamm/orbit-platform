import { useLayoutEffect, useRef, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import { Bookmark, FileText, ImageIcon, Paperclip, Video, X } from "lucide-react";
import { previewBookmark } from "@/app/notes/bookmark";
import { validMedia } from "@/lib/notes-media";
import { youtubeIds } from "@/lib/course";
import { documentMimeForFile, isImageInputFile, prepareImageForUpload } from "@/lib/image-resize";
import { useMessages } from "@/lib/i18n/provider";

const icons = { image: ImageIcon, imageLink: ImageIcon, file: Paperclip, pdf: FileText, youtube: Video, bookmark: Bookmark };
export const mediaKeys = Object.keys(icons) as (keyof typeof icons)[];
export type MediaKey = keyof typeof icons;
type Panel = "imageLink" | "youtube" | "bookmark" | "media" | "uploading" | "uploadError";

async function upload(account: string, file: File): Promise<JSONContent> {
  const data = new FormData();
  if (isImageInputFile(file)) {
    const prepared = await prepareImageForUpload(file);
    data.set("file", prepared.blob, prepared.name);
  } else {
    const mime = documentMimeForFile(file);
    data.set("file", mime ? file.slice(0, file.size, mime) : file, file.name);
  }
  const response = await fetch("/api/notes/files", {
    method: "POST", headers: { "X-Orbit-Notes": account }, body: data, signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw Error("Upload failed");
  const attrs = await response.json();
  const type = attrs.mime.startsWith("image/") ? "image" : attrs.mime === "application/pdf" ? "pdf" : "attachment";
  return { type, attrs };
}

export function useMedia(account: string, knowledge = false) {
  const [panel, setPanel] = useState<Panel | null>(null);

  function insert(editor: Editor, content: JSONContent) {
    if (editor.isDestroyed || !editor.isEditable) return;
    // Insert at the caret without replacing selected text.
    const inserted = editor.commands.insertContentAt(editor.state.selection.to, content);
    setPanel(inserted ? null : "uploadError");
    if (!inserted) return;
    const { selection } = editor.state;
    if (content.type === "youtube" && !selection.empty && selection.$from.nodeAfter?.type.name === "youtube" && selection.$to.nodeAfter?.isTextblock) {
      editor.commands.setTextSelection(selection.to + 1);
    }
    editor.commands.focus();
  }

  async function send(editor: Editor, file: File) {
    if (knowledge) return;
    setPanel("uploading");
    try {
      insert(editor, await upload(account, file));
    } catch {
      setPanel("uploadError");
    }
  }

  function open(editor: Editor, key: MediaKey | "media") {
    if (key === "imageLink" || key === "bookmark" || key === "youtube" || key === "media") return setPanel(key);
    if (knowledge) return;
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = key === "image" ? "image/*" : key === "pdf" ? "application/pdf" : ".docx,.xlsx,.txt,.md,.csv,.pdf,image/*";
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (file && !editor.isDestroyed) void send(editor, file);
    };
    picker.click();
  }

  return { open, send, insert, panel, knowledge, close: () => setPanel(null) };
}

export function MediaDialog({ editor, media }: { editor: Editor; media: ReturnType<typeof useMedia> }) {
  const { notes: { close, editor: m } } = useMessages();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { panel } = media;
  const pending = busy || panel === "uploading";
  useLayoutEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, [panel]);

  async function submit() {
    const url = input.current?.value.trim() ?? "";
    if (pending) return;
    if (!url && panel !== "imageLink") return;
    if (panel === "imageLink") {
      if (!validMedia("imageLink", { url })) return setError(m.invalidImageLink);
      media.insert(editor, { type: "imageLink", attrs: { url } });
    } else if (panel === "youtube") {
      const [id] = youtubeIds(url);
      if (!id) return setError(m.invalidVideo);
      media.insert(editor, { type: "youtube", attrs: { id } });
    } else {
      setBusy(true);
      const attrs = await previewBookmark(url).catch(() => null);
      setBusy(false);
      if (!attrs) return setError(m.bookmarkError);
      media.insert(editor, { type: "bookmark", attrs });
    }
  }

  if (!panel) return null;
  return <dialog ref={dialog} onCancel={e => { if (pending) e.preventDefault(); else media.close(); }}
    aria-label={m[panel]} className="m-auto max-h-[85dvh] w-[min(92vw,24rem)] overflow-y-auto rounded-2xl border border-line bg-bg px-4 pb-4 text-ink backdrop:bg-black/50">
    <div className="flex min-h-14 items-center justify-between gap-2">
      <h2 className="font-semibold" role="status">{m[panel]}</h2>
      {!pending && <button type="button" className="row-toggle" aria-label={close} onClick={media.close}><X size={18}/></button>}
    </div>
    {panel === "media" && mediaKeys.filter(key => !media.knowledge || !["image", "file", "pdf"].includes(key)).map(key => {
      const Icon = icons[key];
      return <button type="button" key={key} onClick={() => media.open(editor, key)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-2">
        <Icon size={18} className="text-accent"/>{m[key]}
      </button>;
    })}
    {(panel === "imageLink" || panel === "youtube" || panel === "bookmark") && <>
      <input ref={input} type="url" placeholder="https://" aria-label="URL" autoComplete="off" maxLength={2048}
        className="field" disabled={busy} onChange={() => setError("")}
        onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }} />
      {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
      <button type="button" className="button button-primary mt-3 w-full" disabled={busy}
        onClick={submit}>{busy ? m.uploading : m.insert}</button>
    </>}
  </dialog>;
}
