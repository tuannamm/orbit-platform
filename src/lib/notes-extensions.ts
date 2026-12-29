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
  callout, CodeBlockLowlight,
];
