"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { OrbitBrand } from "@/components/orbit-brand";
import Image from "next/image";
import { CalendarDays, ChevronLeft, ChevronRight, ImagePlus, Search, Star, X } from "lucide-react";
import { PageTabs } from "@/components/page-tabs";
import { History, moods } from "./history";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { formatCalendarDayHeading } from "@/lib/i18n/format";
import { isImageInputFile, prepareImageForUpload } from "@/lib/image-resize";
import { addDaysIso } from "@/lib/ui-dates";

type Entry = { mood: number | null; favorite: boolean; body: string; revision: number; photos: string[] };
const icon = "grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface hover:text-accent disabled:opacity-30";
const endpoint = (day: string) => "/api/journal?day=" + day;

export function Journal({ today, userId, initial }: { today: string; userId: string; initial: Entry }) {
  const router = useRouter();
  const { journal: m, dayView: nav, launcher } = useMessages();
  const locale = useLocale();
  const [day, setDay] = useState(today);
  const [photos, setPhotos] = useState(initial.photos);
  const [tab, setTab] = useState("write");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [mood, setMood] = useState(initial.mood);
  const [favorite, setFavorite] = useState(initial.favorite);
  const search = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"day" | "meta" | "photo" | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"saving" | "saved" | "conflict" | "retry" | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const saved = useRef(initial);
  const draft = useRef(initial.body);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<Promise<boolean> | null>(null);

  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    if (pending.current) return pending.current;
    if (draft.current === saved.current.body) {
      setStatus(null);
      return Promise.resolve(true);
    }
    async function flush() {
      try {
        setStatus("saving");
        while (draft.current !== saved.current.body) {
          const body = draft.current;
          const payload = JSON.stringify({ body, revision: saved.current.revision });
          const res = await fetch(endpoint(day), {
            method: "PUT", headers: { "X-Orbit-Journal": userId, "Content-Type": "application/json" },
            body: payload, keepalive: new Blob([payload]).size < 64000,
          });
          if (!res.ok) {
            setStatus(res.status === 409 ? "conflict" : "retry");
            return false;
          }
          saved.current = { ...saved.current, body, revision: (await res.json()).revision };
        }
        setStatus("saved");
        return true;
      } catch {
        setStatus("retry");
        return false;
      } finally {
        pending.current = null;
      }
    }
    pending.current = flush();
    return pending.current;
  }, [day, userId]);

  useEffect(() => {
    return () => {
      window.clearTimeout(timer.current);
      if (draft.current !== saved.current.body) void save();
    };
  }, [save]);

  useEffect(() => {
    const background = () => { if (document.hidden) void save(); };
    const leaving = (event: BeforeUnloadEvent) => {
      if (pending.current || draft.current !== saved.current.body || busy === "photo" || busy === "meta") event.preventDefault();
    };
    document.addEventListener("visibilitychange", background);
    window.addEventListener("beforeunload", leaving);
    return () => {
      document.removeEventListener("visibilitychange", background);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [save, busy]);

  async function update(change: { mood: number | null } | { favorite: boolean }) {
    if (busy) return;
    setBusy("meta");
    setError("");
    try {
      const res = await fetch(endpoint(day), {
        method: "PATCH", headers: { "X-Orbit-Journal": userId, "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      if (!res.ok) throw Error();
      if ("mood" in change) setMood(change.mood);
      else setFavorite(change.favorite);
    } catch {
      setError(m.failed);
    } finally {
      setBusy(null);
    }
  }

  async function clearSamples() {
    if (busy || !window.confirm(m.confirmSamples)) return;
    setBusy("day");
    try {
      const res = await fetch("/api/journal/list", {
        method: "DELETE", headers: { "X-Orbit-Journal": userId, "X-Clear-Samples": "journal" },
      });
      if (!res.ok) throw Error();
      window.location.reload();
    } catch {
      setBusy(null);
      setError(m.failed);
    }
  }

  async function selectTab(next: string) {
    if (busy || next === tab) return;
    setBusy("day");
    if (await save()) {
      setError("");
      if (next === "calendar") setMonth(day.slice(0, 7));
      setTab(next);
    }
    setBusy(null);
  }

  async function open(next: string) {
    if (busy) return;
    setBusy("day");
    setError("");
    try {
      if (!await save()) return;
      const res = await fetch(endpoint(next), { headers: { "X-Orbit-Journal": userId } });
      if (!res.ok) throw Error();
      const entry: Entry = await res.json();
      saved.current = entry;
      draft.current = entry.body;
      if (editor.current) {
        editor.current.value = entry.body;
        editor.current.scrollTop = 0;
      }
      setMood(entry.mood);
      setFavorite(entry.favorite);
      setTab("write");
      setPhotos(entry.photos);
      setStatus(null);
      setDay(next);
    } catch {
      setError(m.load);
    } finally {
      setBusy(null);
    }
  }

  async function photoChange(change: File[] | string) {
    if (busy || (typeof change === "string" && !window.confirm(m.confirm))) return;
    if (typeof change !== "string" && photos.length + change.length > 10) return setError(m.limit);
    setBusy("photo");
    setError("");
    try {
      for (const item of typeof change === "string" ? [change] : change) {
        if (typeof item !== "string" && !isImageInputFile(item)) throw Error();
        const { query, ...action } = typeof item === "string"
          ? { method: "DELETE", query: "&photo=" + item }
          : { method: "POST", query: "", body: (await prepareImageForUpload(item)).blob };
        const res = await fetch(endpoint(day) + query, { ...action, headers: { "X-Orbit-Journal": userId } });
        if (!res.ok) throw Error();
        setPhotos(await res.json());
      }
    } catch {
      setError(m.error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col [--accent:var(--cat-blue)]">
      <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-14 max-w-xl items-center justify-between px-4">
          <h1>
            <OrbitBrand app="Journal" label={launcher.apps} onHome={event => {
              event.preventDefault();
              if (day === today) void selectTab("write");
              else void open(today);
            }} onNavigate={event => {
              if (!busy && !pending.current && draft.current === saved.current.body) return;
              event.preventDefault();
              if (busy) return;
              setBusy("day");
              void save().then(ok => {
                if (ok) router.push("/");
                else setBusy(null);
              });
            }} />
          </h1>
          <button className={icon} disabled={!!busy} aria-label={m.search} onClick={async () => {
            await selectTab("timeline");
            requestAnimationFrame(() => search.current?.focus());
          }}><Search size={20}/></button>
        </div>
      </header>
      <main id="main-content" className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pb-[env(safe-area-inset-bottom)]">
        <div className="flex flex-1 flex-col pt-3 [&_[role=tabpanel]]:flex [&_[role=tabpanel]]:flex-1 [&_[role=tabpanel]]:flex-col">
          <PageTabs label="Orbit Journal" local={{ id: tab, select: selectTab }} tabs={[
            { id: "write", label: m.write }, { id: "timeline", label: m.timeline }, { id: "calendar", label: m.calendar },
          ]}>
            <div className={tab === "write" ? "flex flex-1 flex-col" : "hidden"}>
              <div className="flex items-center justify-between border-b border-line py-2">
                <button className={icon} disabled={!!busy || day <= "0100-01-01"} onClick={() => open(addDaysIso(day, -1))} aria-label={nav.previousDay}><ChevronLeft size={20}/></button>
                <button className="flex min-h-11 items-center gap-2 text-sm font-semibold sm:text-base" disabled={!!busy} onClick={() => selectTab("calendar")} aria-label={nav.chooseDate}>
                  <time dateTime={day}>{formatCalendarDayHeading(day, today, locale)}</time>
                  <CalendarDays size={17} className="shrink-0 text-accent"/>
                </button>
                <button className={icon} disabled={!!busy || day >= "9999-12-31"} onClick={() => open(addDaysIso(day, 1))} aria-label={nav.nextDay}><ChevronRight size={20}/></button>
              </div>
              <div className="flex justify-center gap-1 pt-2" role="group" aria-label={m.mood}>
                {moods.map((face, i) => <button key={face} disabled={!!busy}
                  className="size-11 rounded-full text-2xl opacity-60 transition-opacity hover:opacity-100 aria-pressed:bg-cat-blue-soft aria-pressed:opacity-100 aria-pressed:ring-1 aria-pressed:ring-accent"
                  aria-label={[m.awful, m.bad, m.okay, m.good, m.great][i]} aria-pressed={mood === i + 1}
                  onClick={() => update({ mood: mood === i + 1 ? null : i + 1 })}>{face}</button>)}
              </div>
              <textarea ref={editor} defaultValue={initial.body} readOnly={busy === "day"} maxLength={100000}
                className="min-h-48 w-full flex-1 resize-none bg-transparent py-5 text-base leading-8 placeholder:text-muted [@media(hover:none)]:focus-visible:outline-none"
                placeholder={day === today ? m.prompt : m.past} aria-label={m.past}
                onBlur={save} onChange={event => {
                  draft.current = event.target.value;
                  setStatus("saving");
                  window.clearTimeout(timer.current);
                  timer.current = window.setTimeout(save, 550);
                }} />
              {photos.length > 0 && <ul className="flex gap-2 overflow-x-auto py-3">
                {photos.map((id, i) => {
                  const src = endpoint(day) + "&photo=" + id;
                  return <li key={id} className="relative shrink-0">
                    <a href={src} target="_blank" rel="noreferrer">
                      <Image unoptimized src={src} width={96} height={96} className="size-24 rounded-xl object-cover" alt={m.photo + " " + (i + 1)}/>
                    </a>
                    <button className="absolute top-0 right-0 grid size-10 place-items-center" disabled={!!busy} onClick={() => photoChange(id)} aria-label={m.remove + " " + (i + 1)}>
                      <X size={24} className="rounded-full bg-black/65 p-1 text-white"/>
                    </button>
                  </li>;
                })}
              </ul>}
              <div className="flex items-center justify-between gap-2 border-t border-line py-2">
                <input hidden ref={input} type="file" multiple accept="image/*" onChange={event => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length) void photoChange(files);
                }}/>
                <button className={icon + " text-accent"} aria-label={m.add} disabled={!!busy} onClick={() => input.current?.click()}><ImagePlus size={22}/></button>
                <button className={icon + " aria-pressed:text-cat-orange"} aria-label={m.favorites} aria-pressed={favorite}
                  disabled={!!busy} onClick={() => update({ favorite: !favorite })}><Star size={21} fill={favorite ? "currentColor" : "none"}/></button>
                <div role="status" className="ml-auto text-right text-xs text-muted">
                  {status === "retry" ? <button className="min-h-11 text-accent underline" onClick={save}>{m.retry}</button>
                    : status && m[status]}
                  {busy === "photo" && <p>{m.uploading}</p>}
                </div>
              </div>
            </div>
            {tab === "timeline" && <div className="flex gap-2 pt-3">
              <input type="search" ref={search} className="field min-w-0 flex-1" value={query} maxLength={120}
                placeholder={m.search} aria-label={m.search} onChange={event => setQuery(event.target.value)}/>
              <button className={icon + " aria-pressed:bg-cat-orange-soft aria-pressed:text-cat-orange"} aria-label={m.favorites}
                aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Star size={20} fill={favorites ? "currentColor" : "none"}/></button>
            </div>}
            {tab !== "write" && <History key={tab + month + favorites + query.trim()} userId={userId} day={day} today={today}
              busy={!!busy} clearSamples={clearSamples} open={open} month={tab === "calendar" ? month : undefined} setMonth={setMonth}
              favorites={tab === "timeline" && favorites} query={tab === "timeline" ? query.trim() : ""} />}
          </PageTabs>
        </div>
        {error && <p role="alert" className="py-2 text-sm">{error}</p>}
      </main>
    </div>
  );
}
