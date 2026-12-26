"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { clock, parseOutline, validLessons, type Lesson } from "@/lib/course";
import { addProject, previewUdemy, previewPlaylist, updateProject } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { CategoryPicker } from "@/components/category-picker";
import { DatePickerField } from "@/components/date-picker";
import { useMessages } from "@/lib/i18n/provider";
import { loadMonthCountsClient } from "@/lib/load-month-client";
import type { Project } from "@/lib/projects";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";

function ProjectFormDialogInner({
  project,
  today,
  onClose,
  onSaved,
}: {
  project?: Project;
  today: string;
  onClose: () => void;
  onSaved: (project?: Project) => void;
}) {
  const m = useMessages();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const flight = useRef(false);

  const [course, setCourse] = useState(false);
  const [source, setSource] = useState("outline");
  const [outline, setOutline] = useState("");
  const [url, setUrl] = useState("");
  const [playlist, setPlaylist] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(false);
  const [issue, setIssue] = useState("");
  const labels = m.projects;
  const parsed = parseOutline(outline);
  const lessons = source === "outline" ? parsed.lessons : playlist;
  const importing = course && source !== "manual";
  const blocked = importing && (!validLessons(lessons) || (source === "outline" && parsed.unresolved.length > 0));

  async function preview() {
    setLoading(true);
    setPlaylist([]);
    setIssue("");
    try {
      if (source === "udemy") {
        const videos = await previewUdemy(url.trim());
        if (Array.isArray(videos)) setPlaylist(videos);
        else setIssue(labels[videos ?? "udemyError"]);
        return;
      }
      const rows = await previewPlaylist(url.trim());
      if (rows && rows !== "missingKey") {
        setPlaylist(rows.lessons);
        if (rows.skipped.length) setIssue(labels.skippedVideos(rows.skipped.join(", ")));
      } else setIssue(rows === "missingKey" ? labels.missingKey : labels.unavailable);
    } catch {
      setIssue(source === "udemy" ? labels.udemyError : labels.unavailable);
    } finally {
      setLoading(false);
    }
  }

  async function readFile(file: File) {
    setLoading(true);
    setPlaylist([]);
    setIssue("");
    try {
      const html = /\.html?$/i.test(file.name);
      if (file.size > (html ? 8000000 : 800000)) throw Error();
      const text = await file.text();
      if (html) {
        const { readCurriculum } = await import("@/lib/udemy");
        setPlaylist(readCurriculum(text));
      } else {
        const result = parseOutline(text);
        if (result.unresolved.length || !validLessons(result.lessons)) throw Error();
        setPlaylist(result.lessons);
      }
      setUrl("");
    } catch {
      setIssue(labels.udemyFileError);
    } finally {
      setLoading(false);
    }
  }

  const [name, setName] = useState(project?.name ?? "");
  const [goal, setGoal] = useState(project?.goal ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(project?.categoryId ?? null);
  const [dueDate, setDueDate] = useState<string | null>(project?.dueDate ?? null);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    nameRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  function close() {
    if (pending) return;
    onClose();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current || blocked || loading) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError({ message: "projectNameLength", unauthenticated: false });
      nameRef.current?.focus();
      return;
    }

    const form = new FormData();
    form.set("name", trimmed);
    if (course) form.set("course", "true");
    if (importing) form.set("lessons", JSON.stringify(lessons));
    form.set("goal", goal.trim());
    form.set("categoryId", categoryId ?? "");
    form.set("dueDate", dueDate ?? "");

    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        if (project) {
          const result = await callTaskAction(() => updateProject(project.id, form), ACTION_ERROR.save);
          if (!result.ok) {
            setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
            return;
          }
          onSaved();
        } else {
          const result = await callTaskAction(() => addProject(form), ACTION_ERROR.save);
          if (!result.ok) {
            setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
            return;
          }
          onSaved(result.data.project);
        }
      } finally {
        flight.current = false;
      }
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === dialogRef.current) close();
      }}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className="m-auto max-h-[92dvh] w-[min(calc(100vw-1.5rem),28rem)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/50"
    >
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-bold text-ink">
            {project ? m.projects.editProject : m.projects.newProject}
          </h2>
          <button
            type="button"
            className="button button-quiet px-3"
            disabled={pending}
            onClick={close}
          >
            {m.projects.close}
          </button>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          {m.projects.name}
          <input
            ref={nameRef}
            className="field font-normal"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            disabled={pending}
          />
        </label>

        {!project && <fieldset disabled={pending || loading} className="min-w-0 space-y-3 text-sm">
          <label className="flex flex-col gap-1 font-semibold">{labels.kind}
            <select className="field font-normal" value={course ? "course" : "regular"}
              onChange={event => setCourse(event.target.value === "course")}>
              <option value="regular">{labels.regular}</option>
              <option value="course">{labels.course}</option>
            </select>
          </label>
          {course && <>
            <label className="flex flex-col gap-1 font-semibold">{labels.source}
              <select className="field font-normal" value={source} onChange={event => { setSource(event.target.value); setPlaylist([]); setUrl(""); setIssue(""); }}>
                <option value="outline">{labels.outline}</option>
                <option value="udemy">{labels.udemyLink}</option>
                <option value="youtube">YouTube Playlist</option>
                <option value="manual">{labels.manual}</option>
              </select>
            </label>
            {source === "outline" && <>
              <textarea className="field" rows={5} aria-label={labels.outline} placeholder={labels.example}
                maxLength={200000} value={outline} onChange={event => setOutline(event.target.value)} />
              {/^\s*\d+\s+(?:phần|sections?)\s*[•·]/i.test(outline) && parsed.lessons.length > 0 && !parsed.lessons.some(row => row.chapter) &&
                <p className="text-muted">{labels.noChapters}</p>}
              {parsed.skipped.length > 0 && <details className="text-muted">
                <summary className="cursor-pointer">{labels.untimed} ({parsed.skipped.length})</summary>
                <ul className="max-h-32 overflow-auto">{parsed.skipped.map((title, i) => <li key={i}>{title}</li>)}</ul>
              </details>}
              {parsed.unresolved.length > 0 && <p role="alert" className="wrap-anywhere text-warn-ink">
                {labels.unresolved} · {parsed.unresolved.slice(0, 3).join(" / ")}
              </p>}
              {outline && !validLessons(lessons) && <p role="alert">{labels.invalid}</p>}
            </>}
            {(source === "youtube" || source === "udemy") && <>
              <input className="field" type="url" aria-label={source === "udemy" ? labels.udemyLink : "YouTube Playlist"}
                placeholder={source === "udemy" ? "https://www.udemy.com/course/…" : "https://www.youtube.com/playlist?list=…"}
                value={url} onChange={event => { setUrl(event.target.value); setPlaylist([]); setIssue(""); }} />
              <button type="button" className="button button-quiet" disabled={!url.trim()} onClick={preview}>
                {loading ? "…" : labels.preview}
              </button>
              {issue && <p role="alert">{issue}</p>}
              {source === "udemy" && <label className="block text-muted">
                {labels.udemyFile}
                <input type="file" className="mt-1 block w-full text-sm file:mr-2 file:cursor-pointer file:rounded-lg file:bg-surface-2 file:px-3 file:py-2 file:text-ink"
                  accept=".txt,.html,.htm" onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void readFile(file);
                  }} />
              </label>}
            </>}
            {importing && lessons.length > 0 && <div className="rounded-lg border border-line p-3">
              <p className="font-semibold">{labels.preview} · {source === "udemy" && labels.chapterCount(new Set(lessons.map(row => row.chapter).filter(Boolean)).size)}{lessons.length} video · {clock(lessons.reduce((sum, row) => sum + row.seconds, 0))}</p>
              <ol className="mt-2 max-h-48 space-y-1 overflow-auto">
                {lessons.map((row, i) => <li key={i}>
                  {row.chapter && lessons[i-1]?.chapter !== row.chapter && <strong>{row.chapter}</strong>}
                  <div className="flex justify-between gap-2"><span className="wrap-anywhere">{row.title}</span>
                    <span className="text-muted tabular-nums">{clock(row.seconds)}</span></div>
                </li>)}
              </ol>
            </div>}
          </>}
        </fieldset>}

        <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
          {m.projects.goal}
          <textarea
            className="field min-h-20 font-normal"
            name="goal"
            rows={2}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            maxLength={300}
            placeholder={m.projects.goalPlaceholder}
            disabled={pending}
          />
        </label>

        <CategoryPicker
          value={categoryId}
          onChange={setCategoryId}
          disabled={pending}
        />

        <DatePickerField
          name="dueDate"
          label={m.projects.dueDate}
          title={m.projects.chooseDueDate}
          value={dueDate}
          today={today}
          loadCounts={loadMonthCountsClient}
          onChange={(next) => setDueDate(next)}
        />

        {error && <ActionAlert error={error} />}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="button button-quiet" disabled={pending} onClick={close}>
            {m.projects.cancel}
          </button>
          <button type="submit" className="button button-primary" disabled={pending || loading || blocked}>
            {pending ? m.projects.saving : project ? m.projects.save : m.projects.create}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function ProjectFormDialog({
  open,
  project,
  today,
  onClose,
  onSaved,
}: {
  open: boolean;
  project?: Project;
  today: string;
  onClose: () => void;
  onSaved: (project?: Project) => void;
}) {
  if (!open) return null;
  return (
    <ProjectFormDialogInner
      key={project?.id ?? "new"}
      project={project}
      today={today}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
