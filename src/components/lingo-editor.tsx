"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { X } from "lucide-react";
import { saveWord, saveWords } from "@/app/lingo/actions";
import { BULK_LIMIT, LIMITS, SKILLS, findDuplicate, imageAddress, parseBulk, type Exam, type Word, type WordFields } from "@/lib/lingo";
import { useMessages } from "@/lib/i18n/provider";
import { useUndo } from "./undo-toast";
import { LingoImage } from "./lingo-word";

export function LingoEditor({ exam, word, words, onSaved, onOpenWord, onClose }: {
  exam: Exam; word?: Word; words: Word[]; onSaved: (words: Word[]) => void;
  onOpenWord: (word: Word) => void; onClose: () => void;
}) {
  const m = useMessages().lingo;
  const { notify } = useUndo();
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [pending, start] = useTransition();
  const initial: WordFields = word ?? {
    exam, term: "", meaning: "", reading: "", partOfSpeech: "", topic: "", level: null, skills: [],
    collocations: "", synonyms: "", wordFamily: "", measureWord: "", example: "", exampleReading: "", exampleTranslation: "", imageUrl: "",
  };
  const [draft, setDraft] = useState(initial);
  const [more, setMore] = useState(Boolean(word));
  const [bulk, setBulk] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [remoteDuplicate, setRemoteDuplicate] = useState<Word | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial) || Boolean(text);
  const duplicate = remoteDuplicate ?? findDuplicate(words, { ...draft, id: word?.id });
  const preview = parseBulk(text, exam, words);
  const newCount = preview.filter(line => line.state === "new").length;
  const overLimit = text.split(/\r?\n/).filter(line => line.trim()).length > BULK_LIMIT;
  const invalidImage = Boolean(draft.imageUrl.trim()) && !imageAddress(draft.imageUrl);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty]);

  function close(force = false) {
    if (busy.current || (!force && dirty && !window.confirm(m.discard))) return false;
    dialog.current?.close();
    onClose();
    return true;
  }
  function change<K extends keyof WordFields>(field: K, value: WordFields[K]) {
    setDraft(previous => ({ ...previous, [field]: value }));
    setRemoteDuplicate(null);
    setError("");
  }
  function save() {
    if (busy.current || (!bulk && invalidImage) || (bulk && (!newCount || overLimit))) return;
    busy.current = true;
    setError("");
    start(async () => {
      try {
        const result = bulk ? await saveWords(exam, text) : await saveWord({ ...draft, id: word?.id });
        if (!result.ok) {
          if (result.error === "duplicate" && "word" in result) setRemoteDuplicate(result.word);
          setError(result.error === "duplicate" ? m.duplicate : m[result.error === "failed" ? "failed" : result.error]);
          return;
        }
        onSaved("words" in result ? result.words : [result.word]);
        notify(m.saved);
        busy.current = false;
        close(true);
      } catch {
        setError(m.failed);
      } finally {
        busy.current = false;
      }
    });
  }
  function input(field: keyof Pick<WordFields, "term" | "meaning" | "reading" | "partOfSpeech" | "topic" | "collocations" | "synonyms" | "wordFamily" | "measureWord" | "example" | "exampleReading" | "exampleTranslation" | "imageUrl">, label: string, maximum: number, required = false) {
    const multiline = ["meaning", "example", "exampleReading", "exampleTranslation", "collocations", "synonyms", "wordFamily"].includes(field);
    const props = {
      id: `lingo-${field}`, className: "field mt-1", value: draft[field], maxLength: maximum, required, disabled: pending,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(field, event.target.value),
    };
    return <label className="block text-sm text-muted" key={field}>
      {label}
      {multiline ? <textarea {...props} rows={field === "meaning" ? 2 : 3} /> : <input {...props} type={field === "imageUrl" ? "url" : "text"} autoFocus={field === "term"}
        lang={field === "term" ? exam === "hsk" ? "zh-CN" : "en-GB" : undefined}
        aria-invalid={field === "imageUrl" && invalidImage ? true : undefined}
        aria-describedby={field === "imageUrl" && invalidImage ? "lingo-image-error" : undefined} />}
    </label>;
  }

  return <dialog ref={dialog} aria-labelledby="lingo-editor-title" onCancel={event => { event.preventDefault(); close(); }}
    className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-line bg-surface p-4 pb-0 text-ink backdrop:bg-black/60 sm:inset-0 sm:m-auto sm:w-[min(94vw,32rem)] sm:rounded-2xl">
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 id="lingo-editor-title" className="text-lg font-semibold">{bulk ? m.bulk : `${word ? m.edit : m.add} ${exam.toUpperCase()}`}</h2>
      <button type="button" className="row-toggle" aria-label={m.close} disabled={pending} onClick={() => close()}><X aria-hidden="true" size={20} /></button>
    </div>
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); save(); }}>
      {bulk ? <>
        <label className="block text-sm text-muted">{exam === "hsk" ? m.bulkHsk : m.bulkIelts}
          <textarea autoFocus className="field mt-1" rows={5} value={text} disabled={pending} onChange={event => { setText(event.target.value); setError(""); }} aria-describedby="lingo-bulk-hint" />
        </label>
        <p id="lingo-bulk-hint" className={overLimit ? "text-sm text-danger" : "text-sm text-muted"}>{m.bulkHint}</p>
        <ul className="divide-y divide-line">
          {preview.map((line, index) => <li key={index} className="flex items-start justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 wrap-anywhere">{line.line}</span>
            <span className={`shrink-0 ${line.state === "invalid" ? "text-danger" : "text-muted"}`}>{line.state === "new" ? m.new : line.state === "duplicate" ? m.duplicateLine : m.invalidLine}</span>
          </li>)}
        </ul>
      </> : <>
        {input("term", exam === "hsk" ? m.characters : m.term, LIMITS.term, true)}
        {duplicate && <div className="text-sm text-warn-ink" role="status"><p>{m.duplicate}</p>
          <button type="button" className="min-h-11 text-accent underline" disabled={pending} onClick={() => {
            if (close()) onOpenWord(duplicate);
          }}>{m.openStored}</button>
        </div>}
        {input("meaning", m.meaning, LIMITS.meaning, true)}
        {more && <>
          {input("reading", exam === "hsk" ? m.pinyin : m.reading, LIMITS.reading)}
          {exam === "hsk" ? <>
            {input("measureWord", m.measureWord, LIMITS.measureWord)}
            <label className="block text-sm text-muted">{m.level}<select className="field mt-1" value={draft.level ?? ""} disabled={pending}
              onChange={event => change("level", event.target.value ? Number(event.target.value) : null)}>
              <option value="">—</option>{[1, 2, 3, 4, 5, 6, 7].map(level => <option key={level} value={level}>HSK {level === 7 ? "7–9" : level}</option>)}
            </select></label>
          </> : <>
            {input("collocations", m.collocations, LIMITS.long)}
            {input("synonyms", m.synonyms, LIMITS.long)}
            {input("wordFamily", m.wordFamily, LIMITS.long)}
            {input("topic", m.topic, LIMITS.topic)}
            <fieldset><legend className="text-sm text-muted">{m.skills}</legend>
              <div className="grid grid-cols-2 gap-x-2">{SKILLS.map(skill => <label key={skill} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-accent" checked={draft.skills.includes(skill)} disabled={pending}
                  onChange={event => change("skills", event.target.checked ? [...draft.skills, skill] : draft.skills.filter(value => value !== skill))} />
                {skill === "reading" ? m.readingSkill : m[skill]}
              </label>)}</div>
            </fieldset>
          </>}
          {input("partOfSpeech", m.partOfSpeech, LIMITS.partOfSpeech)}
          {input("example", m.example, LIMITS.long)}
          {exam === "hsk" && input("exampleReading", m.exampleReading, LIMITS.long)}
          {input("exampleTranslation", m.exampleTranslation, LIMITS.long)}
          {input("imageUrl", m.imageUrl, 2048)}
          {invalidImage && <p id="lingo-image-error" role="alert" className="text-sm text-danger">{m.imageInvalid}</p>}
          <LingoImage address={draft.imageUrl} term={draft.term} />
        </>}
      </>}
      <div className="flex flex-wrap justify-between gap-2">
        {!bulk && <button type="button" className="min-h-11 text-sm text-accent" aria-expanded={more} disabled={pending} onClick={() => setMore(!more)}>{m.more}</button>}
        {!word && <button type="button" className="min-h-11 text-sm text-accent" disabled={pending} onClick={() => { setBulk(!bulk); setError(""); }}>{bulk ? m.single : m.bulk}</button>}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="form-actions -mx-4 flex gap-2 bg-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <button type="button" className="button flex-1" disabled={pending} onClick={() => close()}>{m.cancel}</button>
        <button type="submit" className="button button-primary flex-1" disabled={pending || (bulk ? !newCount || overLimit : invalidImage)}>
          {pending ? m.saving : bulk ? m.saveBulk(newCount) : m.save}
        </button>
      </div>
    </form>
  </dialog>;
}
