"use client";

import { useRef, useState } from "react";
import { BookOpen, Languages, ListChecks, NotebookPen, Settings } from "lucide-react";
import Link from "next/link";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { formatCompactDate, formatScheduledDuration } from "@/lib/i18n/format";

type Stats = { today: string; doneOfDay: number; all: number; minutes: number;
  lingoDue: number; met: number; missing: number; written: boolean; note: { id: string; title: string } | null;
};

const apps = ["Plan", "Habits", "Journal", "Notes", "Lingo"];
const card = "flex w-full shrink-0 snap-start items-center justify-between gap-2 rounded-3xl p-4 min-[375px]:p-5 text-white transition-colors sm:p-7 focus-visible:outline-offset-[-4px]";

export default function Launcher({ stats }: { stats?: Stats }) {
  const locale = useLocale();
  const m = useMessages();
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const date = <time dateTime={stats?.today} className="text-sm text-white/80">{stats ? formatCompactDate(stats.today, locale, stats.today) : "—"}</time>;
  const progress = stats?.all ? stats.doneOfDay / stats.all : 0;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-5 pt-[calc(2rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <div className="relative mb-8">
        <Link href="/preferences" aria-label={m.preferences.title} className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink">
          <Settings size={21} />
        </Link>
      <h1 className="flex items-center justify-center gap-2.5 text-3xl font-semibold tracking-tight">
        <svg aria-hidden="true" viewBox="0 0 40 40" className="size-10 text-accent" fill="currentColor">
          <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="3"/>
          <circle cx="20" cy="20" r="5"/>
          <circle cx="31" cy="9" r="5" stroke="var(--bg)" strokeWidth="2"/>
        </svg>
        Orbit
      </h1>
      </div>
      <div ref={track} className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={({ currentTarget: el }) => setActive(Math.round(el.scrollLeft * (apps.length - 1) / (el.scrollWidth - el.clientWidth)))}>
        <Link href="/plan" className={`${card} bg-[#10594f] hover:bg-[#106458]`}>
          <div aria-busy={!stats}>
            <h2 className="text-lg font-semibold">Plan · {m.dayTabs.today}</h2>
            {date}
            <dl className="mt-5 flex flex-wrap gap-x-3 min-[375px]:gap-x-5 gap-y-2 sm:gap-x-9">
              {[[m.dayTabs.completed, stats ? `${stats.doneOfDay}/${stats.all}` : "—"], [m.dayTabs.scheduled, stats ? formatScheduledDuration(stats.minutes, locale) : "—"]].map(([label, value]) => (
                <div key={label} className="flex flex-col-reverse gap-1">
                  <dt className="text-xs text-[#c2eee5]">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums sm:text-xl">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div aria-hidden="true" className="relative grid size-16 min-[350px]:size-20 shrink-0 place-items-center min-[375px]:size-24 sm:size-28">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="8">
              <circle cx="50" cy="50" r="44" stroke="#ffffff24"/>
              {progress > 0 && <circle cx="50" cy="50" r="44" pathLength="1" stroke="#96efdc" strokeLinecap="round" strokeDasharray={`${progress} 1`} />}
            </svg>
            <span className="text-lg font-semibold">{stats?.all ? Math.round(progress * 100) + "%" : "—"}</span>
          </div>
        </Link>
        {[
          { name: "Habits", href: "/habits", color: "bg-[#503779] hover:bg-[#5d418a]", Icon: ListChecks,
            content: <dl className="mt-5 flex gap-4 sm:gap-9">
              {[[m.habitResult.met, stats?.met], [m.habitResult.missing, stats?.missing]].map(([label, count]) => (
                <div key={label} className="flex flex-col-reverse gap-1">
                  <dt className="text-xs text-white/80">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums sm:text-xl">{count ?? "—"}</dd>
                </div>
              ))}
            </dl> },
          { name: "Journal", href: "/journal", color: "bg-[#234974] hover:bg-[#2b5687]", Icon: NotebookPen,
            content: <p className="mt-5 text-lg font-semibold">{!stats ? "—" : stats.written ? m.launcher.written : m.launcher.blank}</p> },
          { name: "Notes", href: stats?.note ? `/notes?note=${stats.note.id}` : "/notes", color: "bg-[#794221] hover:bg-[#894d29]", Icon: BookOpen,
            content: <p className="mt-5 line-clamp-2 text-lg font-semibold wrap-anywhere">{!stats ? "—" : stats.note ? stats.note.title || m.notes.untitled : m.launcher.noNotes}</p> },
          { name: "Lingo", href: "/lingo", color: "bg-[#783658] hover:bg-[#8a4066]", Icon: Languages,
            content: <p className="mt-5 text-lg font-semibold">{stats ? m.lingo.due(stats.lingoDue) : "—"}</p> },
        ].map(({ name, href, color, Icon, content }) => (
          <Link key={name} href={href} className={`${card} ${color}`}>
            <div className="min-w-0" aria-busy={!stats}>
              <h2 className="text-lg font-semibold">{name}{name !== "Notes" && ` · ${m.dayTabs.today}`}</h2>
              {name === "Notes" ? <span className="text-sm text-white/80">{m.launcher.recent}</span> : date}
              {content}
            </div>
            <Icon aria-hidden="true" strokeWidth={1.4} className="mx-2 size-12 shrink-0 text-white/75 sm:mx-5 sm:size-16" />
          </Link>
        ))}
      </div>
      <div className="flex justify-center">
        {apps.map((name, index) => (
          <button key={name} type="button" aria-label={name} aria-pressed={active === index}
            className="group grid h-11 w-11 cursor-pointer place-items-center rounded-lg"
            onClick={() => track.current?.children[index].scrollIntoView({ block: "nearest", inline: "start" })}>
            <span className="h-1.5 w-1.5 rounded-full bg-muted/50 motion-safe:transition-all group-hover:bg-muted group-aria-pressed:w-5 group-aria-pressed:bg-accent" />
          </button>
        ))}
      </div>
      <ul aria-label={m.launcher.apps} className="grid grid-cols-3 gap-2">
        {[
          { name: "Plan", href: "/plan", color: "bg-[#96efdc] text-[#103b35]", path: "M7 5h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4Zm1-2v4m8-4v4M8 14l3 3 5-6" },
          { name: "Habits", href: "/habits", color: "bg-[#d6bcff] text-[#3c235f]", path: "M21 12a9 9 0 1 1-9-9m4 1 2 2 4-4M8 12l3 3 5-5" },
          { name: "Journal", href: "/journal", color: "bg-[#b7d7ff] text-[#163c67]", path: "M5 18V5a2 2 0 0 1 2-2h12v18H7a2 2 0 0 1 0-4h12M9 3v14m3-9h4" },
          { name: "Notes", href: "/notes", color: "bg-[#ffcf99] text-[#603410]", path: "M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm8 18v-6h6M8 8h8M8 12h4" },
          { name: "Lingo", href: "/lingo", color: "bg-[#f6b9dc] text-[#682445]", path: "M4 5h12M10 3v2m4 0c-1 6-4 9-10 12m2-9c2 4 5 7 9 9m0 4 4-10 4 10m-6-3h4" },
          { name: "Money", color: "bg-[var(--cat-orange-soft)] text-[var(--cat-orange)]", path: "M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v12H5a2 2 0 0 1-2-2V6m17 6h-5v4h5" },
        ].map(app => {
          const icon = <>
            <svg aria-hidden="true" viewBox="0 0 24 24" className={`mx-auto mb-2 size-16 rounded-[1.2rem] p-4 sm:size-18 ${app.color}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={app.path}/></svg>
            {app.name}
          </>;
          return <li key={app.name} className="text-center text-sm font-medium">
            {app.href ? <Link href={app.href} className="block rounded-xl hover:text-accent">{icon}</Link> :
              <>{icon}<span className="mt-1 block text-xs font-normal text-muted">{m.launcher.soon}</span></>}
          </li>;
        })}
      </ul>
    </main>
  );
}
