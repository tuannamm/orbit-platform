"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { OrbitBrand } from "@/components/orbit-brand";
import Image from "next/image";
import { CalendarDays, ChevronLeft, ChevronRight, ImagePlus, X } from "lucide-react";
import { DatePickerDialog } from "@/components/date-picker";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { formatCalendarDayHeading } from "@/lib/i18n/format";
import { isImageInputFile, prepareImageForUpload } from "@/lib/image-resize";
import { addDaysIso } from "@/lib/ui-dates";

type Entry = { body: string; revision: number; photos: string[] };
const icon = "grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface hover:text-accent disabled:opacity-30";
const endpoint = (day: string) => "/api/journal?day=" + day;

export function Journal({ today, userId, initial }: { today: string; userId: string; initial: Entry }) {
  const router = useRouter();
  const { journal: m, dayView: nav, launcher } = useMessages();
  const locale = useLocale();
  const [day, setDay] = useState(today);
  const [photos, setPhotos] = useState(initial.photos);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState<"day" | "photo" | null>(null);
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
      if (pending.current || draft.current !== saved.current.body || busy === "photo") event.preventDefault();
    };
    document.addEventListener("visibilitychange", background);
    window.addEventListener("beforeunload", leaving);
    return () => {
      document.removeEventListener("visibilitychange", background);
      window.removeEventListener("beforeunload", leaving);
    };
  }, [save, busy]);

  async function open(next: string | null) {
    setPicker(false);
    if (!next || next === day || busy) return;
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
        <h1 className="mx-auto flex min-h-14 max-w-xl items-center px-4">
          <OrbitBrand app="Journal" label={launcher.apps} onNavigate={event => {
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
      </header>
      <main id="main-content" className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between border-b border-line py-2">
          <button className={icon} disabled={!!busy || day <= "0100-01-01"} onClick={() => open(addDaysIso(day, -1))} aria-label={nav.previousDay}><ChevronLeft size={20}/></button>
          <button className="flex min-h-11 items-center gap-2 text-sm font-semibold sm:text-base" disabled={!!busy} onClick={() => setPicker(true)} aria-label={nav.chooseDate}>
            <time dateTime={day}>{formatCalendarDayHeading(day, today, locale)}</time>
            <CalendarDays size={17} className="shrink-0 text-accent"/>
          </button>
          <button className={icon} disabled={!!busy || day >= "9999-12-31"} onClick={() => open(addDaysIso(day, 1))} aria-label={nav.nextDay}><ChevronRight size={20}/></button>
        </div>
        {picker && <DatePickerDialog title={nav.chooseDate} value={day} today={today} allowClear={false} onSelect={open} onClose={() => setPicker(false)} />}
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
        {error && <p role="alert" className="py-2 text-sm">{error}</p>}
        <div className="flex items-center justify-between gap-2 border-t border-line py-2">
          <input hidden ref={input} type="file" multiple accept="image/*" onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void photoChange(files);
          }}/>
          <button className={icon + " text-accent"} aria-label={m.add} disabled={!!busy} onClick={() => input.current?.click()}><ImagePlus size={22}/></button>
          <div role="status" className="text-right text-xs text-muted">
            {status === "retry" ? <button className="min-h-11 text-accent underline" onClick={save}>{m.retry}</button>
              : status && m[status]}
            {busy === "photo" && <p>{m.uploading}</p>}
          </div>
        </div>
      </main>
    </div>
  );
}
