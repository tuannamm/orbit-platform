"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, X } from "lucide-react";
import { NotesEditor } from "./notes-editor";
import { useMessages } from "@/lib/i18n/provider";
import { KINDS, matchesWord, type Entry, type EntryInput, type EntrySummary, type Exam, type Kind, type Word } from "@/lib/lingo";
import { loadEntry, saveEntry, deleteEntry } from "@/app/lingo/actions";

let historyCleanup: Promise<void> = Promise.resolve();

export default function LingoKnowledge({ account, exam, entries, words, selected, onSelect, onEntries, onWord, registerGuard }: {
  account: string; exam: Exam; entries: EntrySummary[]; words: Word[]; selected: string | null;
  onSelect: (id: string | null) => void; onEntries: (entries: EntrySummary[]) => void; onWord: (word: Word) => void;
  registerGuard: (guard: (() => boolean) | null) => void;
}) {
  const { knowledge: k, lingo: m, launcher } = useMessages();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [draft, setDraft] = useState<EntryInput | null>(null);
  const [baseline, setBaseline] = useState("");
  const dirty = Boolean(draft && JSON.stringify(draft) !== baseline);
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [group, setGroup] = useState("");
  const [wordQuery, setWordQuery] = useState("");
  const [version, setVersion] = useState(0);
  const request = useRef(0);
  const guard = () => !dirtyRef.current || window.confirm(m.discard);
  useEffect(() => {
    registerGuard(() => !dirtyRef.current || window.confirm(m.discard));
    return () => registerGuard(null);
  }, [registerGuard, m.discard]);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty]);
  const viewing = Boolean(draft || selected);
  useEffect(() => {
    if (!viewing) return;
    const token = crypto.randomUUID();
    const url = window.location.href;
    let active = true;
    let installed = false;
    const back = () => {
      if (!guard()) window.history.pushState({ ...window.history.state, lingoKnowledge: token }, "", url);
      else { dirtyRef.current = false; setDraft(null); onSelect(null); }
    };
    void historyCleanup.then(() => {
      if (!active) return;
      window.history.pushState({ ...window.history.state, lingoKnowledge: token }, "", url);
      window.addEventListener("popstate", back);
      installed = true;
    });
    return () => {
      active = false;
      window.removeEventListener("popstate", back);
      if (installed && window.location.href === url && window.history.state?.lingoKnowledge === token) {
        // Wait for this traversal before installing the next visit's listener.
        historyCleanup = new Promise(resolve => window.addEventListener("popstate", () => resolve(), { once: true }));
        window.history.back();
      }
    };
    // Reading and editing share one history entry for the whole visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewing]);
  useEffect(() => {
    const token = ++request.current;
    if (!selected) { queueMicrotask(() => setEntry(null)); return; }
    queueMicrotask(() => { setError(""); setEntry(null); });
    void loadEntry(selected).then(result => {
      if (request.current !== token) return;
      if (result.ok) setEntry(result.entry); else setError(failure(result.error));
    }).catch(() => { if (request.current === token) setError(m.failed); });
  // Labels change with the active locale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, m.failed, k.invalid, k.entryLimit, k.missing]);
  function failure(error: "invalid" | "limit" | "missing" | "failed") {
    return error === "failed" ? m.failed : error === "limit" ? k.entryLimit : k[error];
  }
  function edit(value?: Entry) {
    const next: EntryInput = value ? { ...value, wordIds: value.wordIds.filter(id => words.some(word => word.id === id)) } : { revision: 0, exam, kind: "grammar", title: "", topic: "", level: null, wordIds: [], body: "", document: { type: "doc", content: [{ type: "paragraph" }] } };
    setWordQuery(""); setBaseline(JSON.stringify(next)); setDraft(next); setConflict(false); setError(""); setVersion(v => v + 1);
  }
  function close() { if (guard()) { dirtyRef.current = false; setDraft(null); setError(""); } }
  async function save() {
    if (!draft || pending) return;
    setPending(true); setError("");
    try {
      // Tiptap attributes need plain JSON objects across the server-action boundary.
      const result = await saveEntry({ ...draft, document: JSON.parse(JSON.stringify(draft.document)) });
      if (!result.ok) { setConflict(result.error === "conflict"); setError(result.error === "conflict" ? k.conflict : failure(result.error)); return; }
      onEntries([result.entry, ...entries.filter(e => e.id !== result.entry.id)]);
      setEntry({ ...draft, ...result.entry }); dirtyRef.current = false; setDraft(null); onSelect(result.entry.id);
    } catch { setError(m.failed); } finally { setPending(false); }
  }
  async function reload() {
    if (!draft?.id || !window.confirm(k.reloadConfirm)) return;
    setPending(true);
    try { const result = await loadEntry(draft.id); if (result.ok) { setEntry(result.entry); edit(result.entry); } else setError(failure(result.error)); }
    catch { setError(m.failed); } finally { setPending(false); }
  }
  async function remove() {
    if (!entry || pending || !window.confirm(k.deleteTitle)) return;
    setPending(true);
    try { const result = await deleteEntry(entry.id); if (result.ok) { onEntries(entries.filter(e => e.id !== entry.id)); onSelect(null); } else setError(failure(result.error)); }
    catch { setError(m.deleteFailed); } finally { setPending(false); }
  }
  const groups = [...new Set(entries.filter(e => e.exam === exam).map(e => exam === "hsk" ? String(e.level ?? "") : e.topic).filter(Boolean))].sort();
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\u0111/g, "d");
  const metadata = (e: EntrySummary) => e.exam === "hsk" ? e.level ? `HSK ${e.level === 7 ? "7–9" : e.level}` : "" : e.topic;
  const filtered = entries.filter(e => e.exam === exam && (!kind || e.kind === kind) && (!group || (exam === "hsk" ? String(e.level ?? "") : e.topic) === group) && fold(e.title).includes(fold(query.trim())));
  return <section className="space-y-3">
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {draft ? <div className="space-y-3" data-knowledge-editor="">
      <div className="flex justify-between gap-2"><h2 className="text-lg font-semibold">{draft.id ? m.edit : k.add}</h2><button className="button" disabled={pending} onClick={close}>{m.close}</button></div>
      <label className="block text-sm text-muted">{k.name}<input autoFocus className="field mt-1" maxLength={200} value={draft.title} disabled={pending} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label className="block text-sm text-muted">{k.kind}<select className="field mt-1" value={draft.kind} disabled={pending} onChange={e => setDraft({ ...draft, kind: e.target.value as Kind })}>{KINDS.filter(v => exam === "ielts" || v !== "idea").map(v => <option key={v} value={v}>{k[v]}</option>)}</select></label>
      {exam === "ielts" ? <label className="block text-sm text-muted">{m.topic}<input className="field mt-1" maxLength={80} value={draft.topic} disabled={pending} onChange={e => setDraft({ ...draft, topic: e.target.value })} /></label> : <label className="block text-sm text-muted">{m.level}<select className="field mt-1" value={draft.level ?? ""} onChange={e => setDraft({ ...draft, level: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{[1,2,3,4,5,6,7].map(v => <option key={v} value={v}>HSK {v === 7 ? "7–9" : v}</option>)}</select></label>}
      <fieldset disabled={pending}><legend className="text-sm text-muted">{k.related}</legend>
        <label className="block text-sm text-muted">{m.search}<input className="field mt-1" value={wordQuery} onChange={e => setWordQuery(e.target.value)} /></label>
        <div className="mt-2 flex flex-wrap gap-2">
          {words.filter(w => draft.wordIds.includes(w.id)).map(w => <button key={w.id} type="button" className="button max-w-full text-left" aria-label={k.removeWord(w.term)} onClick={() => setDraft({ ...draft, wordIds: draft.wordIds.filter(id => id !== w.id) })}><span className="min-w-0 wrap-anywhere" lang={exam === "hsk" ? "zh-CN" : "en-GB"}>{w.term}</span><X size={16} aria-hidden="true" className="shrink-0" /></button>)}
        </div>
        {wordQuery.trim() && <ul className="mt-2 divide-y divide-line">
          {words.filter(w => !draft.wordIds.includes(w.id) && matchesWord(w, wordQuery)).slice(0,20).map(w => <li key={w.id}><button type="button" className="min-h-11 w-full py-2 text-left wrap-anywhere disabled:opacity-50" disabled={draft.wordIds.length >= 50} onClick={() => setDraft({ ...draft, wordIds: [...draft.wordIds,w.id] })}><span lang={exam === "hsk" ? "zh-CN" : "en-GB"}>{w.term}</span> · {w.meaning}</button></li>)}
          {!words.some(w => !draft.wordIds.includes(w.id) && matchesWord(w, wordQuery)) && <li className="py-2 text-sm text-muted">{m.noMatches}</li>}
        </ul>}
        {draft.wordIds.length >= 50 && <p className="mt-1 text-sm text-muted">{k.limit}</p>}

      </fieldset>
      <h3>{k.content}</h3><div className="knowledge-editor min-w-0 overflow-hidden rounded-xl border border-line bg-surface">
        <NotesEditor key={version} knowledge account={account} noteId="knowledge" onNavigate={() => {}} body={draft.body} document={draft.document} disabled={pending} onChange={(body, document) => setDraft(previous => previous ? { ...previous, body, document } : previous)}>{null}</NotesEditor>
      </div>
      {conflict && <button className="button" disabled={pending} onClick={reload}>{k.reload}</button>}
      <div className="sticky bottom-0 flex gap-2 border-t border-line bg-surface py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"><button className="button flex-1" disabled={pending} onClick={close}>{m.cancel}</button><button className="button button-primary flex-1" disabled={pending || !draft.title.trim()} onClick={save}>{pending ? m.saving : m.save}</button></div>
    </div> : selected ? entry ? <article className="knowledge-readonly space-y-3">
      <button className="button" onClick={() => onSelect(null)}><ChevronLeft size={18} aria-hidden="true" />{k.back}</button><h2 className="text-[22px] font-semibold wrap-anywhere">{entry.title}</h2><p className="text-sm text-muted">{k[entry.kind]}{metadata(entry) && ` · ${metadata(entry)}`}</p>
      <NotesEditor key={entry.id + entry.revision} knowledge account={account} noteId={entry.id} onNavigate={() => {}} body={entry.body} document={entry.document} disabled onChange={() => {}}>{null}</NotesEditor>
      {words.some(w => entry.wordIds.includes(w.id)) && <h3 className="font-semibold">{k.related}</h3>}{words.filter(w => entry.wordIds.includes(w.id)).map(w => <button className="button mr-2 mb-2 max-w-full wrap-anywhere" key={w.id} onClick={() => onWord(w)} lang={exam === "hsk" ? "zh-CN" : "en-GB"}>{w.term}</button>)}
      <div className="flex gap-2"><button className="button" onClick={() => edit(entry)}>{m.edit}</button><button className="button button-danger" disabled={pending} onClick={remove}>{m.delete}</button></div>
    </article> : <p role="status">{error || launcher.loading}</p> : <>
      <button className="button button-primary" onClick={() => edit()}>{k.add}</button>
      <label className="block text-sm text-muted">{k.search}<input className="field mt-1" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-2"><label className="text-sm text-muted">{k.kind}<select className="field mt-1" value={kind} onChange={e => setKind(e.target.value)}><option value="">{k.allKinds}</option>{KINDS.filter(v => exam === "ielts" || v !== "idea").map(v => <option key={v} value={v}>{k[v]}</option>)}</select></label><label className="text-sm text-muted">{exam === "hsk" ? m.level : m.topic}<select className="field mt-1" value={group} onChange={e => setGroup(e.target.value)}><option value="">{exam === "hsk" ? m.allLevels : m.allTopics}</option>{groups.map(v => <option key={v} value={v}>{exam === "hsk" ? `HSK ${v === "7" ? "7–9" : v}` : v}</option>)}</select></label></div>
      <ul className="divide-y divide-line">{filtered.map(e => <li key={e.id}><button className="min-h-11 w-full py-3 text-left wrap-anywhere" onClick={() => onSelect(e.id)}><strong>{e.title}</strong><br /><span className="text-sm text-muted">{k[e.kind]}{metadata(e) && ` · ${metadata(e)}`}</span></button></li>)}</ul>
      {!filtered.length && <p className="text-sm text-muted">{query.trim() || kind || group ? k.noMatches : k.empty}</p>}
    </>}
  </section>;
}
