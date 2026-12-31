"use client";

import { HabitDetail } from "./habit-detail";
import type { Insight } from "./habit-insights";
import type { getHabitEntries } from "@/lib/habit-entries";
import type { getHabitReviews } from "@/lib/habit-review";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronDown, Ellipsis, Folder, Plus, Trash2, X } from "lucide-react";
import { clearHabits, changeGroup, changeHabit, saveGroup } from "@/app/habits/actions";
import { isYesNoHabit } from "@/lib/habit-schedule";
import type { getHabits } from "@/lib/habits";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import { findScrollContainer, scrollAtEdge } from "./drag-handle";
import { EmptyState } from "./empty-state";
import { HabitForm } from "./habit-form";
import { HabitIcon } from "./habit-icon";

type Data = Awaited<ReturnType<typeof getHabits>>;
type Habit = Data["habits"][number];
type Group = Data["groups"][number];

export function HabitManager({ data, samples, insights, selected, today, entries, reviews }: {
  data: Data; samples: string[]; insights: Insight[]; selected: string; today: string;
  entries: Awaited<ReturnType<typeof getHabitEntries>>; reviews: Awaited<ReturnType<typeof getHabitReviews>>;
}) {
  const [detail, setDetail] = useState("");
  const insight = insights.find(i => i.habit.id === detail);
  const { habits, groups } = data;
  const { habitStats: t, habitForm } = useMessages();
  const mEntry = useMessages().habitEntry;
  const locale = useLocale();
  const m = useMessages().habitManager;
  const labels = useMessages().habits;
  const router = useRouter();
  const [editing, setEditing] = useState<Habit | "new" | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const active = habits.filter(h => !h.archivedAt);
  const archived = habits.filter(h => h.archivedAt);

  useEffect(() => {
    if (managing) dialog.current?.showModal();
  }, [managing]);

  function run(action: () => Promise<{ ok: boolean; error?: string }>, success?: () => void) {
    if (pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          const code = result.error;
          setError(code === "invalid" || code === "duplicate" || code === "missing" ? m[code] : m.failed);
          return;
        }
        success?.();
        router.refresh();
      } catch {
        setError(m.failed);
      }
    });
  }

  function arrows(name: string, index: number, total: number, move: (action: "up" | "down") => void) {
    if (total < 2) return null;
    return <>
      <button type="button" className="row-toggle" disabled={pending || index === 0} aria-label={m.up + " " + name} onClick={() => move("up")}><ArrowUp size={17} /></button>
      <button type="button" className="row-toggle" disabled={pending || index === total - 1} aria-label={m.down + " " + name} onClick={() => move("down")}><ArrowDown size={17} /></button>
    </>;
  }

  function section(id: string, title: string, rows: Habit[], closed = false) {
    if (!rows.length) return null;
    return <details key={id} open={!closed} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold">
        <ChevronDown size={16} className="shrink-0 -rotate-90 text-muted group-open:rotate-0" />
        <span className="wrap-anywhere">{title}</span>
        <span className="text-xs font-normal text-muted">{rows.length}</span>
      </summary>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {rows.map((habit, index) => {
          const action = habit.archivedAt ? "restore" : habit.pausedAt ? "resume" : "pause";
          const unit = habit.measure === "duration" ? m.minutes : habit.unit;
          const amount = habit.measure === "check" ? m.times(Number(habit.target)) : Number(habit.target).toLocaleString(locale === "vi" ? "vi-VN" : "en-US");
          const goal = isYesNoHabit(habit) ? habitForm.yesNo : [habit.direction === "limit" ? "≤" : "≥", amount, unit].filter(Boolean).join(" ") + "/" + m[habit.period];
          const category = data.categories.find(item => item.id === habit.categoryId);
          const update = (op: Parameters<typeof changeHabit>[1]) => {
            if (op === "delete" && !window.confirm(habit.name + "\n" + m.removeHabit)) return;
            run(() => changeHabit(habit.id, op), () => {
              if (op !== "up" && op !== "down") setMenu(null);
            });
          };
          return <li key={habit.id}>
            <div className="flex items-center pr-1">
              <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-3 py-3 text-left hover:bg-surface-2" disabled={pending} aria-haspopup="dialog" onClick={() => setDetail(habit.id)}>
                <HabitIcon icon={habit.icon} color={habit.color} />
                <span className="min-w-0 text-sm font-medium wrap-anywhere">
                  {habit.name} {samples.includes(habit.id) && <span className="rounded-md bg-cat-violet-soft px-1.5 py-0.5 text-xs text-accent">{t.sample}</span>}
                  <span className="mt-0.5 block text-xs font-normal text-muted">
                    {[!habit.archivedAt && habit.pausedAt && m.paused, goal, category?.name].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
              <button type="button" className="row-toggle" disabled={pending} aria-label={m.actions + " " + habit.name} aria-expanded={menu === habit.id} onClick={() => setMenu(menu === habit.id ? null : habit.id)}><Ellipsis size={20} /></button>
            </div>
            {menu === habit.id && <div className="flex flex-wrap items-center gap-1 border-t border-line bg-bg px-2 py-1 text-sm">
              <button className="min-h-11 px-2" onClick={() => setEditing(habit)}>{mEntry.edit}</button>
              {!habit.archivedAt && arrows(habit.name, index, rows.length, update)}
              <button className="min-h-11 cursor-pointer px-2 text-accent" disabled={pending} onClick={() => update(action)}>{m[action]}</button>
              {!habit.archivedAt && <button className="min-h-11 cursor-pointer px-2" disabled={pending} onClick={() => update("archive")}>{m.archive}</button>}
              <button className="row-toggle ml-auto text-danger" disabled={pending} aria-label={m.remove + " " + habit.name} onClick={() => update("delete")}><Trash2 size={17} /></button>
            </div>}
          </li>;
        })}
      </ul>
    </details>;
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className="button" disabled={pending} onClick={() => { setError(""); setManaging(true); }}><Folder size={17} />{m.groups}</button>
      <button type="button" className="button button-primary" disabled={pending} onClick={() => setEditing("new")}><Plus size={18} />{m.newHabit}</button>
    </div>
    {!managing && error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {!habits.length && <EmptyState label={labels.empty} />}
    {groups.map(g => section(g.id, g.name, active.filter(h => h.groupId === g.id)))}
    {section("ungrouped", m.ungrouped, active.filter(h => !h.groupId))}
    {section("archived", m.archived, archived, true)}
    <details className="border-t border-line py-3 text-sm">
      <summary className="cursor-pointer py-2 font-medium text-muted">{t.clean}</summary>
      {(["sample", "all"] as const).map(mode => {
        if (mode === "sample" && !samples.length) return null;
        const sample = mode === "sample";
        const label = sample ? t.removeSample : t.removeAll;
        const hint = sample ? t.sampleHint : t.allHint;
        return <div key={mode} className="my-3 space-y-2">
          <p className="text-muted">{hint}</p>
          <button type="button" className="button button-danger w-full" disabled={pending} onClick={() => {
            if (!window.confirm(label + "?\n" + hint)) return;
            run(() => clearHabits(mode), () => {
              setMenu(null);
              for (const h of habits) {
                if (sample && !samples.includes(h.id)) continue;
                try {
                  for (const key of Object.keys(localStorage)) {
                    if (key.startsWith("orbit:timer:" + h.id + ":")) localStorage.removeItem(key);
                  }
                } catch { /* Storage may be disabled. */ }
              }
            });
          }}>{label}</button>
        </div>;
      })}
    </details>
    {insight && <HabitDetail data={data} insight={insight} selected={selected} today={today}
      entries={entries.filter(e => e.habitId === detail)} reviews={reviews} close={() => setDetail("")}/>}
    {editing && <HabitForm data={data} habit={editing === "new" ? undefined : editing} close={() => setEditing(null)} />}
    {managing && <dialog ref={dialog} aria-label={m.groups} className="m-auto max-h-[85dvh] w-[min(90vw,30rem)] rounded-2xl border border-line bg-bg p-3 text-ink backdrop:bg-black/50"
      onCancel={event => { if (pending) event.preventDefault(); }}
      onClose={() => { setManaging(false); setGroup(null); setError(""); setDrop(null); }}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{m.groups}</h2>
        <button className="row-toggle" disabled={pending} aria-label={m.close} onClick={() => dialog.current?.close()}><X size={18} /></button>
      </div>
      <form key={group?.id ?? "new"} className="flex items-center gap-1" onSubmit={event => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = new FormData(form);
        run(() => saveGroup(values), () => { form.reset(); setGroup(null); });
      }}>
        {group && <input type="hidden" name="id" value={group.id} />}
        <input name="name" required maxLength={80} className="field min-w-0 flex-1" aria-label={m.groupName} placeholder={m.newGroup} defaultValue={group?.name} disabled={pending} />
        {group && <button type="button" className="row-toggle" disabled={pending} aria-label={m.cancel} onClick={() => setGroup(null)}><X size={18} /></button>}
        <button type="submit" disabled={pending} className="button button-primary px-3" aria-label={group ? m.save : m.newGroup}>{group ? m.save : <Plus size={18} />}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl bg-surface empty:hidden">
        {groups.map((g, index) => <li key={g.id} data-habit-group="" className={group?.id === g.id ? "bg-cat-violet-soft" : ""}
          style={{ boxShadow: drop === index ? "inset 0 2px var(--accent)" : drop === groups.length && index === drop - 1 ? "inset 0 -2px var(--accent)" : undefined }}>
          <div className="flex items-center">
            <button type="button" className="size-11 shrink-0 touch-none cursor-grab select-none text-xs tabular-nums text-muted active:cursor-grabbing" disabled={pending || groups.length < 2} aria-label={m.move + " " + g.name}
              onPointerDown={event => {
                if (event.isPrimary && event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={event => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                scrollAtEdge(findScrollContainer(event.currentTarget), event.clientY);
                const rows = dialog.current!.querySelectorAll("[data-habit-group]");
                const before = Array.from(rows).findIndex(row => {
                  const rect = row.getBoundingClientRect();
                  return event.clientY < rect.top + rect.height / 2;
                });
                setDrop(before < 0 ? groups.length : before);
              }}
              onLostPointerCapture={() => setDrop(null)}
              onPointerUp={() => {
                if (drop !== null && drop !== index && drop !== index + 1) run(() => changeGroup(g.id, "move", groups[drop]?.id));
                setDrop(null);
              }}>
              {String(index + 1).padStart(2, "0")}
            </button>
            <button className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 pr-4 text-left text-sm font-medium wrap-anywhere aria-expanded:text-accent" disabled={pending} aria-expanded={group?.id === g.id} aria-label={m.rename + " " + g.name} onClick={() => {
              setError("");
              setGroup(group?.id === g.id ? null : g);
            }}>
              {g.name}
              <span className="shrink-0 text-xs font-normal tabular-nums text-muted">{active.filter(h => h.groupId === g.id).length}</span>
            </button>
          </div>
          {group?.id === g.id && <div className="flex flex-wrap items-center gap-x-3 px-3 text-xs">
            {index > 0 && <button className="min-h-11 cursor-pointer" disabled={pending} onClick={() => run(() => changeGroup(g.id, "up"))}>{m.up}</button>}
            {index < groups.length - 1 && <button className="min-h-11 cursor-pointer" disabled={pending} onClick={() => run(() => changeGroup(g.id, "down"))}>{m.down}</button>}
            <button className="ml-auto min-h-11 cursor-pointer text-danger" disabled={pending} onClick={() => {
              if (window.confirm(g.name + "\n" + m.removeGroup)) run(() => changeGroup(g.id, "delete"), () => setGroup(null));
            }}>{m.remove}</button>
          </div>}
        </li>)}
      </ul>
    </dialog>}
  </div>;
}
