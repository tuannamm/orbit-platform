"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeftRight, Plus } from "lucide-react";
import { deleteWord, rateWord } from "@/app/lingo/actions";
import { matchesWord, rated, wordStatus, type EntrySummary, type Exam, type Word, type WordStatus } from "@/lib/lingo";
import { useMessages } from "@/lib/i18n/provider";
import { OrbitBrand } from "./orbit-brand";
import { PageTabs } from "./page-tabs";
import { EmptyState } from "./empty-state";
import { useUndo } from "./undo-toast";
import { LingoEditor } from "./lingo-editor";
import { LingoDetails, LingoListen } from "./lingo-word";

const LingoKnowledge = dynamic(() => import("./lingo-knowledge"));

export function LingoWorkspace({ initial, today, account, initialEntries }: { initial: Word[]; today: string; account: string; initialEntries: EntrySummary[] }) {
  const m = useMessages();
  const { hasToasts } = useUndo();
  // shortcut: load and search up to 5,000 words locally; paginate on the server if the account limit grows.
  const [words, setWords] = useState(initial);
  const [exam, setExam] = useState<Exam>("ielts");
  const [entries, setEntries] = useState(initialEntries);
  const [entryId, setEntryId] = useState<string | null>(null);
  const leaveGuard = useRef<(() => boolean) | null>(null);
  const registerGuard = useCallback((guard: (() => boolean) | null) => { leaveGuard.current = guard; }, []);
  const selectTab = (value: string) => { if (!leaveGuard.current || leaveGuard.current()) setTab(value); };
  const [tab, setTab] = useState("review");
  const [editor, setEditor] = useState<{ word?: Word } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [navigation, setNavigation] = useState(0);
  const [done, setDone] = useState({ ielts: 0, hsk: 0 });
  useEffect(() => {
    try {
      const stored = localStorage.getItem("orbit:lingo:exam");
      if (stored === "ielts" || stored === "hsk") queueMicrotask(() => setExam(stored));
    } catch { /* Storage may be disabled. */ }
  }, []);
  function selectExam(next: Exam) {
    if (leaveGuard.current && !leaveGuard.current()) return;
    setExam(next);
    setEntryId(null);
    setOpen(null);
    try { localStorage.setItem("orbit:lingo:exam", next); } catch { /* Storage may be disabled. */ }
  }
  function update(incoming: Word[]) {
    setWords(previous => {
      const replaced = new Map(incoming.map(word => [word.id, word]));
      return [...incoming.filter(word => !previous.some(old => old.id === word.id)), ...previous.map(word => replaced.get(word.id) ?? word)];
    });
  }
  const selected = words.filter(word => word.exam === exam);
  return <div className="min-h-dvh [--accent:var(--cat-pink)]">
    <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-14 max-w-xl flex-wrap items-center justify-between gap-x-2 px-4">
        <h1><OrbitBrand app="Lingo" label={m.launcher.apps} onNavigate={event => { if (leaveGuard.current && !leaveGuard.current()) event.preventDefault(); }} onHome={event => { if (leaveGuard.current && !leaveGuard.current()) event.preventDefault(); }} /></h1>
        <div role="group" aria-label={m.lingo.exam} className="my-1 flex rounded-xl border border-line p-0.5">
          {(["ielts", "hsk"] as const).map(value => <button key={value} type="button" aria-pressed={exam === value}
            className="min-h-11 rounded-lg px-3 text-sm text-muted aria-pressed:bg-surface-2 aria-pressed:font-semibold aria-pressed:text-accent"
            onClick={() => selectExam(value)}>{value.toUpperCase()}</button>)}
        </div>
      </div>
    </header>
    <main id="main-content" className="mx-auto max-w-xl space-y-4 px-4 pt-4 pb-[calc(10rem+env(safe-area-inset-bottom)+var(--toast-space,0px))]">
      <PageTabs label="Orbit Lingo" local={{ id: tab, select: selectTab }} tabs={[
        { id: "review", label: m.lingo.review }, { id: "words", label: m.lingo.words }, { id: "knowledge", label: m.knowledge.title },
      ]}>
        {tab === "review" ? <LingoReview key={exam} words={selected} today={today} done={done[exam]}
          onWord={word => update([word])} onRated={() => setDone(previous => ({ ...previous, [exam]: previous[exam] + 1 }))}
          onWords={() => setTab("words")} /> : tab === "knowledge" ? <LingoKnowledge key={exam} account={account} exam={exam} entries={entries} words={selected} selected={entryId} onSelect={setEntryId} onEntries={setEntries} registerGuard={registerGuard} onWord={word => { setOpen(word.id); setNavigation(v => v + 1); setTab("words"); }} /> : <LingoWords key={exam + navigation} exam={exam} words={selected} today={today} open={open} onOpen={setOpen}
          entries={entries} onEntry={id => { setEntryId(id); setTab("knowledge"); }} onEdit={word => setEditor({ word })} onDelete={id => setWords(previous => previous.filter(word => word.id !== id))} />}
      </PageTabs>
    </main>
    {tab === "words" && <div className="pointer-events-none fixed inset-x-0  z-10 mx-auto flex max-w-xl justify-end px-4" style={{ bottom: `calc(${hasToasts ? "4.75rem" : "1.25rem"} + env(safe-area-inset-bottom) + var(--toast-space, 0px))` }}>
      <button type="button" className="button button-primary pointer-events-auto min-h-13 rounded-full px-5 shadow-lg" onClick={() => setEditor({})}>
        <Plus aria-hidden="true" size={18} />{m.lingo.add}
      </button>
    </div>}
    {editor && <LingoEditor exam={exam} word={editor.word} words={words} onSaved={update} onClose={() => setEditor(null)} onOpenWord={word => {
      update([word]); setTab("words"); setOpen(word.id); setNavigation(previous => previous + 1);
    }} />}
  </div>;
}

function LingoReview({ words, today, done, onWord, onRated, onWords }: {
  words: Word[]; today: string; done: number; onWord: (word: Word) => void; onRated: () => void; onWords: () => void;
}) {
  const m = useMessages().lingo;
  const [reverse, setReverse] = useState(false);
  const [answer, setAnswer] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const busy = useRef(false);
  const front = useRef<HTMLDivElement>(null);
  const answerElement = useRef<HTMLDivElement>(null);
  const focusTarget = useRef<"front" | "answer" | null>(null);
  const due = words.filter(word => word.dueOn <= today);
  const word = due[0];
  useEffect(() => {
    if (pending || !focusTarget.current) return;
    (focusTarget.current === "answer" ? answerElement.current : front.current)?.focus();
    focusTarget.current = null;
  }, [answer, pending, word?.id, word?.box, word?.dueOn]);
  function rate(remembered: boolean) {
    if (!word || busy.current) return;
    busy.current = true;
    setError("");
    start(async () => {
      try {
        const result = await rateWord(word.id, { box: word.box, dueOn: word.dueOn }, remembered);
        if (result.ok) {
          onWord(result.word);
          onRated();
          focusTarget.current = "front";
          setAnswer(false);
        } else if (result.error === "stale") {
          onWord(result.word);
          focusTarget.current = "front";
          setAnswer(false);
          setError(m.stale);
        } else {
          setError(result.error === "missing" ? m.missing : m.rateFailed);
          return;
        }
      } catch {
        setError(m.rateFailed);
      } finally {
        busy.current = false;
      }
    });
  }
  return <div className="space-y-3">
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {!word ? <div ref={front} tabIndex={-1} className="flex min-h-[420px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface p-5 text-center">
      {!words.length && <div aria-hidden="true"><EmptyState label="" compact /></div>}
      <h2 className="text-xl font-semibold">{words.length ? m.done : m.empty}</h2>
      <p className="text-sm text-muted">{words.length ? m.doneHint : m.emptyHint}</p>
      <button type="button" className="min-h-11 text-sm text-accent" onClick={onWords}>{m.viewWords}</button>
    </div> : <>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
        <p>{m.due(due.length)}</p>
        <button type="button" className="flex min-h-11 items-center gap-1 text-accent" disabled={pending} onClick={() => { setReverse(!reverse); setAnswer(false); setError(""); }}>
          {reverse ? m.meaningToTerm : m.termToMeaning}<ArrowLeftRight aria-hidden="true" size={16} />
        </button>
      </div>
      <div role="progressbar" aria-label={m.progress} aria-valuemin={0} aria-valuemax={done + due.length} aria-valuenow={done}
        className="h-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full bg-accent" style={{ width: `${100 * done / (done + due.length)}%` }} />
      </div>
      <div className="flex min-h-[420px] flex-col rounded-2xl border border-line bg-surface px-5 py-6">
        <div ref={front} tabIndex={-1} className={`flex flex-col items-center justify-center gap-2 text-center ${answer ? "pb-[18px]" : "flex-1"}`}>
          {reverse && !answer ? <p className="text-2xl font-semibold wrap-anywhere">{word.meaning}</p> : <>
            <p lang={word.exam === "hsk" ? "zh-CN" : "en-GB"} className={`max-w-full leading-tight wrap-anywhere ${word.exam === "hsk" ? "text-[72px] font-medium" : "text-[34px] font-semibold tracking-tight"}`}>{word.term}</p>
            {(word.exam === "ielts" || answer) && <>
              <p lang={word.exam === "hsk" ? "zh-Latn" : "en-GB"} className="text-muted wrap-anywhere">{word.reading}</p>
              <LingoListen word={word} />
            </>}
          </>}
        </div>
        {answer && <div ref={answerElement} tabIndex={-1} className="flex-1 border-t border-line pt-4">
          <p className="text-xl font-semibold wrap-anywhere">{word.meaning}</p>
          <LingoDetails word={word} />
        </div>}
      </div>
      {answer ? <div className="grid grid-cols-2 gap-2">
        {[false, true].map(remembered => <button key={String(remembered)} type="button" disabled={pending}
          className={`button min-h-[60px] flex-col gap-0 text-base font-semibold ${remembered ? "button-primary" : ""}`} onClick={() => rate(remembered)}>
          {remembered ? m.remember : m.forget}<small className="text-[13px] font-normal">{m.interval(rated(word.box, today, remembered).days)}</small>
        </button>)}
      </div> : <button type="button" className="button button-primary min-h-[60px] w-full text-base font-semibold" onClick={() => {
        focusTarget.current = "answer"; setAnswer(true);
      }}>{m.showAnswer}</button>}
    </>}
  </div>;
}

function LingoWords({ entries, onEntry, exam, words, today, open, onOpen, onEdit, onDelete }: {
  entries: EntrySummary[]; onEntry: (id: string) => void; exam: Exam; words: Word[]; today: string; open: string | null; onOpen: (id: string | null) => void;
  onEdit: (word: Word) => void; onDelete: (id: string) => void;
}) {
  const m = useMessages().lingo;
  const { notify } = useUndo();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [status, setStatus] = useState("");
  const [count, setCount] = useState(() => Math.max(100, Math.ceil((words.findIndex(word => word.id === open) + 1) / 100) * 100));
  const [removing, setRemoving] = useState<Word | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const busy = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const groups = [...new Set(words.map(word => word.exam === "hsk" ? String(word.level ?? "") : word.topic).filter(Boolean))].sort();
  const filtered = words.filter(word => matchesWord(word, query) && (!group || (word.exam === "hsk" ? String(word.level ?? "") : word.topic) === group)
    && (!status || wordStatus(word.box) === status));
  useEffect(() => {
    if (removing) dialog.current?.showModal();
  }, [removing]);
  function remove() {
    if (!removing || busy.current) return;
    busy.current = true;
    setFailed(false);
    start(async () => {
      try {
        const result = await deleteWord(removing.id);
        if (!result.ok) return setFailed(true);
        dialog.current?.close();
        onDelete(removing.id);
        setRemoving(null);
        notify(m.deleted);
      } catch { setFailed(true); }
      finally { busy.current = false; }
    });
  }
  return <div className="space-y-3">
    <label className="block text-sm text-muted">{m.search}
      <input type="search" className="field mt-1" value={query} placeholder={exam === "hsk" ? m.searchHsk : m.searchIelts}
        onChange={event => { setQuery(event.target.value); setCount(100); }} />
    </label>
    <div className="grid grid-cols-2 gap-2">
      <label className="min-w-0 text-sm text-muted">{exam === "hsk" ? m.level : m.topic}
        <select className="field mt-1" value={group} onChange={event => { setGroup(event.target.value); setCount(100); }}>
          <option value="">{exam === "hsk" ? m.allLevels : m.allTopics}</option>
          {groups.map(value => <option key={value} value={value}>{exam === "hsk" ? `HSK ${value === "7" ? "7–9" : value}` : value}</option>)}
        </select>
      </label>
      <label className="min-w-0 text-sm text-muted">{m.status}
        <select className="field mt-1" value={status} onChange={event => { setStatus(event.target.value); setCount(100); }}>
          <option value="">{m.allStatuses}</option>{(["new", "learning", "mastered"] as WordStatus[]).map(value => <option key={value} value={value}>{m[value]}</option>)}
        </select>
      </label>
    </div>
    <ul className="divide-y divide-line">
      {filtered.slice(0, count).map(word => <li key={word.id}>
        <button type="button" className="flex min-h-11 w-full items-baseline justify-between gap-3 py-3 text-left" aria-expanded={open === word.id}
          aria-controls={`word-${word.id}`} onClick={() => onOpen(open === word.id ? null : word.id)}>
          <span className="min-w-0 wrap-anywhere"><span lang={word.exam === "hsk" ? "zh-CN" : "en-GB"} className={word.exam === "hsk" ? "mr-1 text-[22px] font-medium" : "font-semibold"}>{word.term}</span>{" "}
            <span lang={word.exam === "hsk" ? "zh-Latn" : "en-GB"} className="text-sm text-muted">{word.reading}</span><br />{word.meaning}</span>
          <span className={`shrink-0 text-[13px] ${word.dueOn <= today ? "font-semibold text-accent" : "text-muted"}`}>
            {word.dueOn <= today ? m.today : <time dateTime={word.dueOn}>{m.dueIn(Math.round((Date.parse(word.dueOn + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000))}</time>}
          </span>
        </button>
        {open === word.id && <div id={`word-${word.id}`} className="pb-3">
          <LingoDetails word={word} />
          <LingoRelated entries={entries.filter(entry => entry.wordIds.includes(word.id))} onEntry={onEntry} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <LingoListen word={word} />
            <button type="button" className="button ml-auto" aria-label={`${m.edit} ${word.term}`} onClick={() => onEdit(word)}>{m.edit}</button>
            <button type="button" className="button button-danger" aria-label={`${m.delete} ${word.term}`} onClick={() => { setFailed(false); setRemoving(word); }}>{m.delete}</button>
          </div>
        </div>}
      </li>)}
    </ul>
    {!filtered.length && <><div aria-hidden="true"><EmptyState label="" /></div><p className="text-center text-sm text-muted">{words.length ? m.noMatches : m.empty}</p></>}
    {filtered.length > count && <button type="button" className="button w-full" onClick={() => setCount(count + 100)}>{m.showMore}</button>}
    <dialog ref={dialog} aria-labelledby="lingo-delete-title" aria-describedby="lingo-delete-hint" onCancel={event => {
      if (pending) event.preventDefault(); else setRemoving(null);
    }} className="m-auto w-[min(94vw,28rem)] space-y-3 rounded-2xl border border-line bg-surface p-4 text-ink backdrop:bg-black/50">
      <h2 id="lingo-delete-title" className="font-semibold">{m.deleteTitle}</h2>
      <p className="wrap-anywhere" lang={removing?.exam === "hsk" ? "zh-CN" : "en-GB"}>{removing?.term}</p>
      <p id="lingo-delete-hint" className="text-sm text-muted">{m.deleteHint}</p>
      {failed && <p role="alert" className="text-sm text-danger">{m.deleteFailed}</p>}
      <div className="flex gap-2">
        <button type="button" className="button flex-1" disabled={pending} onClick={() => { dialog.current?.close(); setRemoving(null); }}>{m.cancel}</button>
        <button type="button" className="button button-danger flex-1" disabled={pending} onClick={remove}>{m.delete}</button>
      </div>
    </dialog>
  </div>;
}

function LingoRelated({ entries, onEntry }: { entries: EntrySummary[]; onEntry: (id: string) => void }) {
  const m = useMessages().knowledge;
  return entries.length ? <div><h3 className="mt-3 text-sm font-semibold">{m.relatedEntries}</h3>{entries.map(entry => <button key={entry.id} className="min-h-11 w-full text-left text-sm text-accent wrap-anywhere" onClick={() => onEntry(entry.id)}>{entry.title}</button>)}</div> : null;
}
