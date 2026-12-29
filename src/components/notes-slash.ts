import { shift, size } from "@floating-ui/dom";
import { Extension, type ChainedCommands } from "@tiptap/core";
import { Suggestion, type SuggestionProps } from "@tiptap/suggestion";
import { messagesFor, type Locale, type Messages } from "@/lib/i18n/messages";

type Block = {
  key: keyof Messages["notes"]["editor"];
  hint: string;
  apply: (chain: ChainedCommands) => ChainedCommands;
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
];

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}|\s/gu, "").toLowerCase().replace(/\u0111/g, "d");
}

export function notesSlash(locale: Locale) {
  const m = messagesFor(locale).notes;
  const commands = blocks.map(block => {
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
        floatingUi: {
          strategy: "fixed",
          middleware: [shift({ padding: 8 }), size({ padding: 8, apply({ availableHeight, elements }) {
            elements.floating.style.maxHeight = Math.min(272, Math.max(0, availableHeight)) + "px";
          } })],
        },
        items: ({ query }) => {
          const term = normalize(query);
          return commands.filter(({ names }) => names.some(name => name.includes(term))).map(({ block }) => block);
        },
        command: ({ editor, range, props }) => props.apply(editor.chain().focus().deleteRange(range)).run(),
        render() {
          const list = document.createElement("div");
          list.className = "z-50 min-w-[min(14rem,90vw)] max-w-[90vw] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1 text-ink shadow-xl";
          list.id = "notes-slash";
          list.setAttribute("role", "listbox");
          list.setAttribute("aria-label", m.slash);
          list.onmousedown = event => event.preventDefault();
          let unmount: (() => void) | undefined;
          let active = 0;

          function select(index: number, editor: HTMLElement) {
            active = index;
            Array.from(list.children).forEach((el, i) => el.setAttribute("aria-selected", String(i === index)));
            const item = list.children[index];
            if (item) editor.setAttribute("aria-activedescendant", item.id);
          }

          return {
            onStart({ mount }) {
              unmount = mount(list);
            },
            onUpdate({ items, editor, command }: SuggestionProps<Block, Block>) {
              const dom = editor.view.dom;
              dom.removeAttribute("aria-activedescendant");
              list.hidden = !items.length;
              if (list.hidden) dom.removeAttribute("aria-controls");
              else dom.setAttribute("aria-controls", list.id);
              list.replaceChildren(...items.map((block, index) => {
                const option = document.createElement("button");
                option.type = "button";
                option.tabIndex = -1;
                option.id = list.id + "-" + index;
                option.className = "flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-surface-2 aria-selected:bg-cat-orange-soft aria-selected:text-cat-orange";
                option.setAttribute("role", "option");
                const hint = document.createElement("span");
                hint.className = "w-7 font-mono text-xs text-muted";
                hint.setAttribute("aria-hidden", "true");
                hint.textContent = block.hint;
                option.append(hint, m.editor[block.key]);
                option.onclick = () => command(block);
                return option;
              }));
              list.scrollTop = 0;
              select(0, dom);
            },
            onKeyDown({ event, view }) {
              const count = list.childElementCount;
              if (!count || event.isComposing) return false;
              if (event.key === "Enter") (list.children[active] as HTMLButtonElement).click();
              else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                select((active + (event.key === "ArrowDown" ? 1 : -1) + count) % count, view.dom);
                list.children[active].scrollIntoView({ block: "nearest" });
              } else return false;
              return true;
            },
            onExit({ editor }) {
              unmount?.();
              if (editor.isDestroyed) return;
              editor.view.dom.removeAttribute("aria-controls");
              editor.view.dom.removeAttribute("aria-activedescendant");
            },
          };
        },
      })];
    },
  });
}
