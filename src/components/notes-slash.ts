import { suggestionMenu } from "./notes-suggestions";
import { Extension, type Editor, type ChainedCommands } from "@tiptap/core";
import { Suggestion } from "@tiptap/suggestion";
import { messagesFor, type Locale, type Messages } from "@/lib/i18n/messages";

import { mediaKeys, type MediaKey } from "./notes-media";

type Block = {
  key: keyof Messages["notes"]["editor"];
  hint: string;
  apply: (chain: ChainedCommands) => ChainedCommands;
  media?: MediaKey;
};

const blocks: Block[] = [
  { key: "heading1", hint: "H1", apply: c => c.setHeading({ level: 1 }) },
  { key: "heading2", hint: "H2", apply: c => c.setHeading({ level: 2 }) },
  { key: "heading3", hint: "H3", apply: c => c.setHeading({ level: 3 }) },
  { key: "paragraph", hint: "P", apply: c => c.setParagraph() },
  { key: "bulletList", hint: "•", apply: c => c.toggleBulletList() },
  { key: "orderedList", hint: "1.", apply: c => c.toggleOrderedList() },
  { key: "taskList", hint: "[ ]", apply: c => c.toggleTaskList() },
  { key: "codeBlock", hint: "</>", apply: c => c.setCodeBlock() },
  { key: "blockquote", hint: ">", apply: c => c.setBlockquote() },
  { key: "callout", hint: "!", apply: c => c.toggleWrap("callout") },
  { key: "table", hint: "▦", apply: c => c.insertTable({ rows: 3, cols: 3 }) },
  { key: "horizontalRule", hint: "---", apply: c => c.setHorizontalRule() },
  ...mediaKeys.map(key => ({ key, hint: "+", media: key, apply: (chain: ChainedCommands) => chain })),
];

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}|\s/gu, "").toLowerCase().replace(/\u0111/g, "d");
}

export function notesSlash(locale: Locale, open: (editor: Editor, key: MediaKey) => void, knowledge = false) {
  const m = messagesFor(locale).notes;
  const commands = blocks.filter(block => !knowledge || !["image", "file", "pdf"].includes(block.key)).map(block => {
    const { key, hint } = block;
    const names = [m.editor[key], key, hint, messagesFor("en").notes.editor[key]];
    if (key === "taskList") names.push("todo");
    return { block, names: names.map(normalize) };
  });
  return Extension.create({
    name: "notesSlash",
    priority: 1100,
    addProseMirrorPlugins() {
      return [Suggestion<Block, Block>({
        editor: this.editor,
        char: "/",
        allow: ({ editor }) => editor.isEditable && !editor.isActive("codeBlock") && !editor.isActive("code"),
        items: ({ query }) => {
          const term = normalize(query);
          return commands.filter(({ names }) => names.some(name => name.includes(term))).map(({ block }) => block);
        },
        command: ({ editor, range, props }) => {
          props.apply(editor.chain().focus().deleteRange(range)).run();
          if (props.media) open(editor, props.media);
        },
        ...suggestionMenu<Block>("notes-slash", m.slash, (option, block) => {
          const hint = document.createElement("span");
          hint.className = "w-7 font-mono text-xs text-muted";
          hint.setAttribute("aria-hidden", "true");
          hint.textContent = block.hint;
          option.append(hint, m.editor[block.key]);
        }),
      })];
    },
  });
}
