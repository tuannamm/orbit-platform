import { shift, size } from "@floating-ui/dom";
import type { SuggestionOptions } from "@tiptap/suggestion";

export function suggestionMenu<T>(
  id: string, label: string, fill: (option: HTMLButtonElement, item: T) => void,
  status?: (loading: boolean) => string,
): Pick<SuggestionOptions<T, T>, "floatingUi" | "render"> {
  return {
    floatingUi: {
      strategy: "fixed",
      middleware: [shift({ padding: 8 }), size({ padding: 8, apply({ availableHeight, elements }) {
        elements.floating.style.maxHeight = Math.min(272, Math.max(0, availableHeight)) + "px";
      } })],
    },
    render() {
      const list = document.createElement("div");
      list.className = "z-50 min-w-[min(14rem,90vw)] max-w-[90vw] overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface p-1 text-ink shadow-xl";
      list.id = id;
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", label);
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
        onUpdate({ items, editor, command, loading }) {
          const dom = editor.view.dom;
          dom.removeAttribute("aria-activedescendant");
          list.hidden = !items.length && !status;
          if (list.hidden) dom.removeAttribute("aria-controls");
          else dom.setAttribute("aria-controls", list.id);
          list.replaceChildren(...items.map((item, index) => {
            const option = document.createElement("button");
            option.type = "button";
            option.tabIndex = -1;
            option.id = list.id + "-" + index;
            option.className = "flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-surface-2 aria-selected:bg-cat-orange-soft aria-selected:text-cat-orange";
            option.setAttribute("role", "option");
            fill(option, item);
            option.onclick = () => command(item);
            return option;
          }));
          if (!items.length && status) list.textContent = status(loading);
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
  };
}
