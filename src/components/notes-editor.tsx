"use client";

import { ImageLightbox } from "./image-lightbox";
import { useEffect, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { allowed, noteExtensions } from "@/lib/notes-extensions";
import type { JSONContent } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { createLowlight, common } from "lowlight";
import {
  Bold, Braces, Code, Columns2, Heading1, Heading2, Heading3, Italic, Link2, List,
  ListChecks, ListOrdered, Paperclip, MessageSquareText, Minus, Quote, Redo2, Rows2,
  Strikethrough, Table2, Trash2, Underline, Undo2, type LucideIcon,
} from "lucide-react";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import { notesSlash } from "./notes-slash";
import { notesWiki } from "./notes-wiki";
import { MediaDialog, useMedia } from "./notes-media";
import "./notes-editor.css";

const lowlight = createLowlight(common);
type Labels = Messages["notes"]["editor"];

function codeBlocks(labels: Labels) {
  return CodeBlockLowlight.extend({
    addNodeView() {
      return () => {
        const dom = document.createElement("div");
        dom.className = "note-code";
        const pre = document.createElement("pre");
        const contentDOM = document.createElement("code");
        pre.append(contentDOM);
        const button = document.createElement("button");
        button.type = "button";
        button.contentEditable = "false";
        button.textContent = labels.copy;
        let timer: ReturnType<typeof setTimeout>;
        button.onclick = async () => {
          try {
            await navigator.clipboard.writeText(contentDOM.textContent ?? "");
            button.textContent = labels.copied;
          } catch {
            button.textContent = labels.failed;
          }
          clearTimeout(timer);
          timer = setTimeout(() => { button.textContent = labels.copy; }, 1800);
        };
        dom.append(button, pre);
        return { dom, contentDOM, stopEvent: event => event.target === button, destroy: () => clearTimeout(timer) };
      };
    },
  }).configure({ lowlight, enableTabIndentation: true });
}

function editLink(editor: Editor, m: Labels) {
  const { from, to } = editor.state.selection;
  let internal = false;
  editor.state.doc.nodesBetween(from, to, node => {
    if (node.type.name === "wikiLink") internal = true;
  });
  if (internal) return;
  const input = window.prompt(m.url, editor.getAttributes("link").href ?? "")?.trim();
  if (input === undefined) return;
  const chain = editor.chain().focus().extendMarkRange("link");
  if (!input) return chain.unsetLink().run();
  const href = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : (input.includes("@") ? "mailto:" : "https://") + input;
  if (!allowed(href)) return window.alert(m.invalid);
  if (editor.state.selection.empty && !editor.isActive("link")) {
    return chain.insertContent({ type: "text", text: input, marks: [{ type: "link", attrs: { href } }] }).run();
  }
  chain.setLink({ href }).run();
}

const sizes = [14, 16, 18, 20, 22, 24, 26, 28];

function Toolbar({ editor, m, openMedia, size, resize }: { size: number; resize: (size: number) => void; editor: Editor; m: Labels; openMedia: () => void }) {
  const chain = () => editor.chain().focus();
  function tool(key: keyof Labels, Icon: LucideIcon, run: () => void, active?: boolean) {
    return <button key={key} type="button" title={m[key]} aria-label={m[key]} aria-pressed={active}
      onMouseDown={e => e.preventDefault()} onClick={run}
      className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface-2 aria-pressed:bg-cat-orange-soft aria-pressed:text-accent">
      <Icon size={17} />
    </button>;
  }
  return <div role="group" aria-label={m.format} className="lg:sticky lg:top-[var(--notes-toolbar-top,61px)] z-10 shrink-0 border-b border-line bg-surface">
    <div className="flex overflow-x-auto overscroll-x-none py-1">
      {[-2, 2].map(delta => {
        const label = delta < 0 ? m.smaller : m.larger;
        return <button key={delta} type="button" title={label} aria-label={label}
          disabled={!sizes.includes(size + delta)} onMouseDown={e => e.preventDefault()} onClick={() => resize(size + delta)}
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-sm font-semibold text-muted hover:bg-surface-2 disabled:opacity-40">
          {delta < 0 ? "A−" : "A+"}
        </button>;
      })}
      <span className="sr-only" role="status">{size}px</span>
      {tool("undo", Undo2, () => chain().undo().run())}
      {tool("redo", Redo2, () => chain().redo().run())}
      {tool("media", Paperclip, openMedia)}
      {tool("bold", Bold, () => chain().toggleBold().run(), editor.isActive("bold"))}
      {tool("italic", Italic, () => chain().toggleItalic().run(), editor.isActive("italic"))}
      {tool("underline", Underline, () => chain().toggleUnderline().run(), editor.isActive("underline"))}
      {tool("strike", Strikethrough, () => chain().toggleStrike().run(), editor.isActive("strike"))}
      {tool("link", Link2, () => editLink(editor, m), editor.isActive("link"))}
      {tool("code", Code, () => chain().toggleCode().run(), editor.isActive("code"))}
      {tool("codeBlock", Braces, () => chain().toggleCodeBlock().run(), editor.isActive("codeBlock"))}
      {tool("heading1", Heading1, () => chain().toggleHeading({ level: 1 }).run(), editor.isActive("heading", { level: 1 }))}
      {tool("heading2", Heading2, () => chain().toggleHeading({ level: 2 }).run(), editor.isActive("heading", { level: 2 }))}
      {tool("heading3", Heading3, () => chain().toggleHeading({ level: 3 }).run(), editor.isActive("heading", { level: 3 }))}
      {tool("bulletList", List, () => chain().toggleBulletList().run(), editor.isActive("bulletList"))}
      {tool("orderedList", ListOrdered, () => chain().toggleOrderedList().run(), editor.isActive("orderedList"))}
      {tool("taskList", ListChecks, () => chain().toggleTaskList().run(), editor.isActive("taskList"))}
      {tool("blockquote", Quote, () => chain().toggleBlockquote().run(), editor.isActive("blockquote"))}
      {tool("callout", MessageSquareText, () => chain().toggleWrap("callout").run(), editor.isActive("callout"))}
      {tool("horizontalRule", Minus, () => chain().setHorizontalRule().run())}
      {tool("table", Table2, () => chain().insertTable({ rows: 3, cols: 3 }).run(), editor.isActive("table"))}
    </div>
    {editor.isActive("table") && <div className="flex gap-1 overflow-x-auto overscroll-x-none">
      {([["addRow", Rows2, () => chain().addRowAfter().run()], ["addCol", Columns2, () => chain().addColumnAfter().run()],
        ["removeRow", Rows2, () => chain().deleteRow().run()], ["removeCol", Columns2, () => chain().deleteColumn().run()],
        ["removeTable", Trash2, () => chain().deleteTable().run()]] as const).map(([key, Icon, run]) =>
        <button key={key} type="button" className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 rounded px-2 text-xs hover:bg-surface-2"
          onMouseDown={e => e.preventDefault()} onClick={run}><Icon size={14} />{m[key]}</button>)}
    </div>}
  </div>;
}

export function NotesEditor({ body, document: doc, disabled, onChange, account, noteId, onNavigate, children, knowledge = false }: {
  knowledge?: boolean;
  children: React.ReactNode;
  account: string; noteId: string; onNavigate: (id: string) => void;
  body: string; document: JSONContent | null; disabled: boolean;
  onChange: (body: string, document: JSONContent) => void;
}) {
  const locale = useLocale();
  const { body: label, editor: m } = useMessages().notes;
  const [photo, setPhoto] = useState<{ src: string; name: string; linked: boolean } | null>(null);
  const media = useMedia(account, knowledge);
  const [pasteNotice, setPasteNotice] = useState(false);
  const knowledgeLabels = useMessages().knowledge;
  const sizeKey = "orbit:notes:font-size:" + account;
  const [size, setSize] = useState(() => {
    if (typeof window === "undefined") return 16;
    try {
      const saved = Number(localStorage.getItem(sizeKey));
      return sizes.includes(saved) ? saved : 16;
    } catch { return 16; }
  });
  function resize(next: number) {
    setSize(next);
    try { localStorage.setItem(sizeKey, String(next)); } catch { /* Storage may be unavailable. */ }
  }
  const [initial] = useState(() => ({
    extensions: [
      ...noteExtensions.filter(extension => !knowledge || !["image", "pdf", "attachment", "wikiLink"].includes(extension.name)).map(extension => extension === CodeBlockLowlight ? codeBlocks(m) : extension),
      Placeholder.configure({ placeholder: m.hint }), notesSlash(locale, media.open, knowledge), ...(!knowledge ? [notesWiki(locale, account)] : []),
    ],
    editorProps: { attributes: { role: "textbox", "aria-label": label, "aria-multiline": "true" } },
    content: doc ?? { type: "doc", content: body.split(/\r?\n/).map(text =>
      text ? { type: "paragraph", content: [{ type: "text", text }] } : { type: "paragraph" }) },
  }));
  const editor = useEditor({
    ...initial,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editable: !disabled,
    onUpdate: ({ editor }) => onChange(editor.getText({ blockSeparator: "\n" }), editor.getJSON()),
  });
  useEffect(() => {
    if (editor && editor.isEditable === disabled) editor.setEditable(!disabled, false);
  }, [editor, disabled]);
  return <>
    {pasteNotice && <p role="status" className="p-3 text-sm text-muted">{knowledgeLabels.imageOnly}</p>}
    {editor && !disabled && <Toolbar size={size} resize={resize} editor={editor} m={m} openMedia={() => media.open(editor, "media")} />}
    {editor && media.panel && <MediaDialog editor={editor} media={media} />}
    {photo && <ImageLightbox images={[photo]} index={0} src={image => image.src}
      referrerPolicy={photo.linked ? "no-referrer" : undefined} closeOnBackground onClose={() => setPhoto(null)} />}
    <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-none lg:contents">
      <EditorContent editor={editor} style={editor ? { fontSize: `${size / 16}rem` } : undefined} data-note-id={noteId} className="notes-editor flex min-h-48 flex-auto flex-col"
        onPasteCapture={event => {
          const image = Array.from(event.clipboardData.files).find(file => file.type.startsWith("image/"));
          if (!image || !editor?.isEditable || (!knowledge && editor.isActive("codeBlock"))) return;
          event.preventDefault();
          event.stopPropagation();
          if (knowledge) setPasteNotice(true);
          else void media.send(editor, image);
        }}
        onClickCapture={event => {
          const target = event.target as HTMLElement;
          const image = target.closest("[data-preview]")?.querySelector("img");
          if (image) {
            event.preventDefault();
            event.stopPropagation();
            setPhoto({ src: image.src, name: image.alt, linked: !!image.closest('[data-media="imageLink"]') });
            return;
          }
          const id = target.closest<HTMLElement>("[data-wiki-id]")?.dataset.wikiId;
          if (!disabled && id) {
            event.preventDefault();
            onNavigate(id);
          }
        }}
        onKeyDownCapture={event => {
          if (event.nativeEvent.isComposing) return;
          const target = event.target as HTMLElement;
          const preview = target.hasAttribute("data-preview");
          if (!preview && !target.dataset.wikiId) return;
          if (event.key !== "Enter" && !(preview && event.key === " ")) return;
          event.preventDefault();
          event.stopPropagation();
          target.click();
        }} />
      {children}
    </div>
  </>;
}
