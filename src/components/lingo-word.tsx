"use client";

import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { formatDateCompact } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { imageAddress, wordStatus, type Word } from "@/lib/lingo";

export function LingoListen({ word }: { word: Word }) {
  const m = useMessages().lingo;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const language = word.exam === "hsk" ? "zh-CN" : "en-GB";
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const update = () => setVoices(window.speechSynthesis.getVoices());
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", update);
      window.speechSynthesis.cancel();
    };
  }, []);
  const voice = voices.find(v => v.lang.replace("_", "-").toLowerCase() === language.toLowerCase());
  if (!voice) return null;
  return <button type="button" className="row-toggle text-accent" aria-label={m.listen(word.term)} onClick={() => {
    const speech = new SpeechSynthesisUtterance(word.term);
    speech.lang = language;
    speech.voice = voice;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  }}><Volume2 aria-hidden="true" size={20} /></button>;
}

export function LingoImage({ address, term }: { address: string; term: string }) {
  const m = useMessages().lingo;
  const [failedAddress, setFailedAddress] = useState("");
  const url = imageAddress(address);
  if (!url) return null;
  return <div className="mt-3 flex h-44 w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-2">
    {failedAddress === url ? <p role="status" className="p-3 text-sm text-muted">{m.imageFailed}{" "}
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-accent underline">{m.openImage}</a>
    </p> : (
      // eslint-disable-next-line @next/next/no-img-element -- The contract requires direct images without a server proxy.
      <img
      src={url} alt={m.imageAlt(term)} loading="lazy" referrerPolicy="no-referrer"
      className="h-full w-full object-contain" onError={() => setFailedAddress(url)} />)}
  </div>;
}

export function LingoDetails({ word }: { word: Word }) {
  const locale = useLocale();
  const m = useMessages().lingo;
  const language = word.exam === "hsk" ? "zh-CN" : "en-GB";
  const fields: [string, string, string?][] = [
    [m.partOfSpeech, word.partOfSpeech],
    ...(word.exam === "hsk" ? [[m.level, word.level ? `HSK ${word.level === 7 ? "7–9" : word.level}` : ""], [m.measureWord, word.measureWord, language]] as [string, string, string?][]
      : [[m.topic, word.topic], [m.skills, word.skills.map(s => s === "reading" ? m.readingSkill : m[s]).join(", ")],
        [m.collocations, word.collocations, language], [m.synonyms, word.synonyms, language], [m.wordFamily, word.wordFamily, language]] as [string, string, string?][]),
    [m.example, word.example, language], [m.exampleReading, word.exampleReading, "zh-Latn"],
    [m.exampleTranslation, word.exampleTranslation], [m.status, m[wordStatus(word.box)]], [m.dueOn, formatDateCompact(word.dueOn, undefined, locale)],
  ];
  return <>
    <dl className="mt-3 grid grid-cols-[minmax(0,104px)_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
      {fields.filter(([, value]) => value).map(([label, value, lang]) => <div key={label} className="contents">
        <dt className="text-muted">{label}</dt><dd lang={lang} className="min-w-0 whitespace-pre-wrap wrap-anywhere">{value}</dd>
      </div>)}
    </dl>
    <LingoImage address={word.imageUrl} term={word.term} />
  </>;
}
