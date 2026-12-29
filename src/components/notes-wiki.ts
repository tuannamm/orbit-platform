import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion } from "@tiptap/suggestion";
import { suggestNotes } from "@/app/notes/actions";
import { messagesFor, type Locale } from "@/lib/i18n/messages";
import { suggestionMenu } from "./notes-suggestions";

type Target = { id: string; title: string };

export function notesWiki(locale: Locale, account: string) {
  const { notes: m, journal, errors } = messagesFor(locale);
  return Extension.create({
    name: "notesWiki",
    priority: 1101,
    addProseMirrorPlugins() {
      const currentId = () => this.editor.view.dom.parentElement?.dataset.noteId ?? "";
      let failed = false;
      return [Suggestion<Target, Target>({
        editor: this.editor,
        pluginKey: new PluginKey("notesWiki"),
        char: "[[",
        allowSpaces: true,
        findSuggestionMatch({ $position }) {
          const text = $position.nodeBefore?.text;
          const start = text?.lastIndexOf("[[") ?? -1;
          if (!text || start < 0) return null;
          const query = text.slice(start + 2);
          if (query.length > 200 || /[[\]\n]/.test(query)) return null;
          const to = $position.pos;
          return { query, text: text.slice(start), range: { from: to - query.length - 2, to } };
        },
        allow: ({ editor }) => editor.isEditable && !editor.isActive("codeBlock") && !editor.isActive("code") && !editor.isActive("link"),
        debounce: 160,
        async items({ query, signal }) {
          const rows = await suggestNotes(account, query, currentId()).catch(() => null);
          if (signal.aborted) return [];
          failed = !rows;
          return rows?.filter(row => row.id !== currentId()) ?? [];
        },
        command: ({ editor, range, props }) => {
          if (!editor.isEditable || props.id === currentId()) return;
          editor.chain().focus().insertContentAt(range, {
            type: "wikiLink", attrs: { id: props.id, label: props.title.trim() || m.untitled },
          }).run();
        },
        ...suggestionMenu<Target>("notes-wiki", m.searchNotes, (option, note) => {
          const title = document.createElement("span");
          title.className = "line-clamp-2 text-left wrap-anywhere";
          title.textContent = note.title.trim() || m.untitled;
          option.append(title);
        }, loading => loading ? journal.loading : failed ? errors.load : m.noMatches),
      })];
    },
  });
}
