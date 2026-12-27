"use client";

import { useSaveDrafts } from "./use-save-drafts";
import { createPortal } from "react-dom";
import { Fragment, useEffect, useId, useState, useTransition } from "react";
import type { CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { updateTask } from "@/app/actions";
import type { Task } from "@/db/schema";
import { useMessages } from "@/lib/i18n/provider";
import { compareMatrixTasks, isTodayTask, matrixTodayOnly, QUADRANTS, taskPriority, type MatrixSelection } from "@/lib/matrix";
import { collapseSeriesTasks } from "@/lib/series-plan";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";
import { ActionAlert, type InlineError } from "./action-alert";
import { TaskList } from "./task-list";
import { useUndo } from "./undo-toast";
import { taskDraftKey, taskDraftUpdate, useDraftStore } from "./draft-store";

const colors = { doNow: "--danger", schedule: "--accent", quick: "--warn-ink", drop: "--cat-slate" };

export function MatrixView({ tasks, today, overview, listTarget, beforeNavigate }: { tasks: Task[]; today: string; overview?: "today" | "day"; listTarget?: HTMLElement | null; beforeNavigate?: () => Promise<boolean> }) {
  const m = useMessages();
  const params = useSearchParams();
  const { notify } = useUndo();
  const { drafts, acquireFlight, releaseFlight, closeDraft } = useDraftStore();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<InlineError | null>(null);
  const saveDrafts = useSaveDrafts(today, setError);
  const requested = params.get("quadrant");
  const selected: MatrixSelection | null = requested === "unsorted" || QUADRANTS.some(key => key === requested) ? requested as MatrixSelection : overview ? null : "doNow";
  const todayOnly = Boolean(overview) || matrixTodayOnly(params.get("scope"));
  // The day view already passes only the tasks of its day.
  const scoped = overview ? tasks : todayOnly ? tasks.filter(task => isTodayTask(task, today)) : collapseSeriesTasks(tasks, today);
  const filtered = scoped.slice().sort(compareMatrixTasks);
  const groups = { doNow: [] as Task[], schedule: [] as Task[], quick: [] as Task[], drop: [] as Task[], unsorted: [] as Task[] };
  for (const task of filtered) groups[taskPriority(task, today).quadrant].push(task);

  function navigate(key: string, value: string) {
    setError(null);
    startTransition(async () => {
      if (beforeNavigate && !await beforeNavigate()) return;
      if (!await saveDrafts(draft => Boolean(overview) || (draft.kind === "task" && Boolean(selected && groups[selected].some(task => task.id === draft.item.id))))) return;
      const next = new URLSearchParams(overview ? window.location.search : { tab: "matrix", quadrant: selected ?? "doNow", scope: todayOnly ? "today" : "all" });
      if (overview && key === "quadrant" && (value === selected || value === "")) next.delete("quadrant");
      else next.set(key, value);
      if (overview) window.history.replaceState(null, "", next.size ? `/?${next}` : "/");
      else window.history.pushState(null, "", `/inbox?${next}`);
    });
  }

  function sort(task: Task, important: boolean) {
    const key = taskDraftKey(task.id);
    if (!acquireFlight(key)) return;
    setError(null);
    startTransition(async () => {
      try {
        const form = new FormData();
        const draft = drafts[key];
        if (draft?.kind === "task") {
          for (const [name, value] of taskDraftUpdate(draft.item, draft.fields)) form.set(name, value);
        }
        form.set("important", String(important));
        const result = await callTaskAction(() => updateTask(task.id, form), ACTION_ERROR.save);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        closeDraft(key);
        const target = taskPriority({ ...task, ...(draft?.kind === "task" ? draft.fields : {}), important }, today).quadrant;
        notify(m.matrix.moved(m.matrix[target]), async () => {
          const undo = new FormData();
          undo.set("important", "");
          const restored = await callTaskAction(() => updateTask(task.id, undo), ACTION_ERROR.update);
          if (!restored.ok) notify(m.errors[restored.error]);
        });
      } finally { releaseFlight(key); }
    });
  }

  const drawingId = useId();
  useEffect(() => {
    try { localStorage.removeItem("orbit:today-matrix-folded"); }
    catch { /* Storage may be unavailable in private browsing. */ }
  }, []);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 960px)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const list = selected ? <div id="matrix-list" className="space-y-2">
    {overview && <button type="button" disabled={pending} className="button button-quiet" onClick={() => navigate("quadrant", "")}>{m.todayMatrix.wholeDay}</button>}
    <TaskList title={m.matrix[selected]} description={selected !== "unsorted" ? m.matrix[`${selected}Description`] : undefined} tasks={groups[selected]} today={today} empty={m.matrix.empty} rowActions={selected === "unsorted" ? task => <div className="flex flex-wrap gap-2 px-3 pb-3">
      {[true, false].map(important => <button key={String(important)} type="button" disabled={pending} className="button button-quiet" aria-label={m.matrix.sortTask(task.title, important ? m.matrix.important : m.matrix.notImportant)} onClick={() => sort(task, important)}>{important ? m.matrix.important : m.matrix.notImportant}</button>)}
    </div> : undefined} />
  </div> : null;

  return <div className={overview ? "matrix-overview space-y-2" : "space-y-2 md:space-y-4"}>
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
      {overview && <h2 className="min-w-0 flex-1 text-sm font-semibold">{overview === "today" ? m.todayMatrix.title : m.todayMatrix.dayTitle}</h2>}
      {(overview || groups.unsorted.length > 0) && <button type="button" disabled={pending} aria-pressed={selected === "unsorted"} onClick={() => navigate("quadrant", "unsorted")} className="min-h-11 shrink-0 cursor-pointer rounded-xl border border-line bg-surface px-2 text-xs whitespace-nowrap text-muted min-[360px]:text-sm aria-pressed:border-accent aria-pressed:text-accent">{m.matrix.unsortedCount(groups.unsorted.length)}</button>}
      {!overview && <div role="group" aria-label={m.matrix.scope} className="ml-auto flex shrink-0 rounded-xl border border-line bg-surface">
        {([true, false] as const).map(value => <button key={String(value)} type="button" disabled={pending} aria-pressed={todayOnly === value} onClick={() => navigate("scope", value ? "today" : "all")} className="min-h-11 min-w-11 cursor-pointer rounded-xl px-2 text-sm text-muted aria-pressed:bg-surface-2 aria-pressed:font-semibold aria-pressed:text-accent">{value ? m.matrix.today : m.matrix.all}</button>)}
      </div>}

    </div>
    <div id={drawingId} className="matrix-grid">
      <span aria-hidden="true" />
      <span className="matrix-axis">{m.matrix.urgent}</span>
      <span className="matrix-axis">{m.matrix.notUrgent}</span>
      {QUADRANTS.map((key, index) => <Fragment key={key}>
        {index % 2 === 0 && <span className="matrix-row-axis">{index === 0 ? m.matrix.important : m.matrix.notImportant}</span>}
        <button type="button" disabled={pending} aria-pressed={selected === key} aria-controls={selected ? "matrix-list" : undefined} aria-label={m.matrix.quadrantLabel(m.matrix[key], m.matrix[`${key}Description`], m.common.tasks(groups[key].length))} onClick={() => navigate("quadrant", key)} className="matrix-quadrant" style={{ "--quadrant-color": `var(${colors[key]})` } as CSSProperties}>
          <span className="matrix-quadrant-heading"><span>{key === "quick" ? <><span className="md:hidden">{m.matrix.quickShort}</span><span className="hidden md:inline">{m.matrix.quick}</span></> : m.matrix[key]}</span><span>{groups[key].length}</span></span>
          {groups[key].slice(0, overview ? 2 : 4).map((task, i) => <span className={`matrix-preview ${i >= 2 ? "matrix-preview-wide" : ""}`} key={task.id}>{task.title}</span>)}
          {!overview && groups[key].length > 2 && <span className="matrix-more matrix-more-narrow">{m.matrix.more(groups[key].length - 2)}</span>}
          {!overview && groups[key].length > 4 && <span className="matrix-more matrix-preview-wide">{m.matrix.more(groups[key].length - 4)}</span>}
        </button>
      </Fragment>)}
    </div>
    {error && <ActionAlert error={error} />}
    {overview && filtered.length === 0 && <p className="text-sm text-muted">{overview === "today" ? m.matrix.emptyToday : m.todayMatrix.emptyDay}</p>}
    {!overview && todayOnly && filtered.length === 0 && <p className="rounded-xl border border-line bg-surface px-4 py-2 text-sm text-muted">{m.matrix.emptyToday} <button type="button" className="min-h-11 cursor-pointer font-medium text-accent underline" disabled={pending} onClick={() => navigate("scope", "all")}>{m.matrix.showAll}</button></p>}
    {overview && wide ? listTarget && createPortal(list, listTarget) : list}
  </div>;
}
