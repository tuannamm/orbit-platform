import { mediaNodes } from "./notes-media.ts";
import { Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";

const callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML: () => [{ tag: "aside[data-callout]" }],
  renderHTML: () => ["aside", { "data-callout": "" }, 0],
});

export function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}

const wikiLink = Node.create({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({
    id: { default: null, parseHTML: element => element.getAttribute("data-wiki-id") },
    label: { default: null, parseHTML: element => element.textContent },
  }),
  parseHTML: () => [{ tag: "span[data-wiki-id]", getAttrs: element =>
    uuid(element.getAttribute("data-wiki-id")) && element.textContent.trim() && element.textContent.length <= 200 ? {} : false }],
  renderHTML: ({ node }) => ["span", { "data-wiki-id": node.attrs.id, role: "link", tabindex: 0 }, node.attrs.label],
  renderText: ({ node }) => node.attrs.label,
});

export function allowed(url: string) {
  return /^(https?:\/\/|mailto:)/i.test(url) && URL.canParse(url);
}

export const noteExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] }, codeBlock: false,
    link: { defaultProtocol: "https", markdownLinks: true, isAllowedUri: allowed },
  }),
  TaskList, TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { renderWrapper: true } }),
  callout, wikiLink, CodeBlockLowlight, ...mediaNodes,
];
