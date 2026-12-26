"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useCategories } from "@/components/category-store";
import { ProjectFormDialog } from "@/components/project-form-dialog";
import { useUndo } from "@/components/undo-toast";
import { formatShortTaskDate } from "@/lib/i18n/format";
import { useLocale, useMessages } from "@/lib/i18n/provider";
import type { Project, ProjectSummary } from "@/lib/projects";

function FlagIcon() {
  return (
    <svg
      className="size-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4v16" />
      <path d="M5 5h12l-2.5 4.5L17 14H5" />
    </svg>
  );
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      className={`size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ProjectRow({
  project,
  today,
  quiet,
}: {
  project: ProjectSummary;
  today: string;
  quiet: boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  const categories = useCategories();
  const category = project.categoryId ? categories.find((c) => c.id === project.categoryId) : undefined;
  const pct = project.progress.total > 0 ? Math.round((project.progress.done / project.progress.total) * 100) : 0;
  const overdue = project.status === "active" && project.dueDate !== null && project.dueDate < today;

  return (
    <li>
      <Link
        href={`/projects/${project.id}`}
        className="flex min-h-11 flex-col gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
      >
        <div className="flex items-start justify-between gap-2">
          <span className="flex min-w-0 items-start gap-2">
            {category && (
              <span
                aria-hidden="true"
                className="mt-[0.44rem] size-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: `var(--cat-${category.color})` }}
              />
            )}
            <span className="min-w-0 wrap-anywhere text-base font-medium text-ink">{project.name}</span>
          </span>
          <span
            className="shrink-0 text-xs font-medium text-muted tabular-nums pt-0.5"
            aria-label={m.projects.progressLabel(project.progress.done, project.progress.total)}
          >
            {project.progress.done}/{project.progress.total}
          </span>
        </div>

        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuenow={project.progress.done}
          aria-valuemin={0}
          aria-valuemax={Math.max(1, project.progress.total)}
          aria-label={m.projects.progressLabel(project.progress.done, project.progress.total)}
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>

        {(project.nextTask || project.dueDate || quiet) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
            {project.nextTask && (
              <span className="min-w-0 max-w-full truncate">
                <span className="text-quiet">{m.projects.nextPrefix}</span> {project.nextTask.title}
              </span>
            )}
            {project.dueDate && (
              <span className={`inline-flex shrink-0 items-center gap-1 tabular-nums ${overdue ? "font-semibold text-warn-ink" : ""}`}>
                <FlagIcon />
                <span className="sr-only">
                  {m.projects.dueLabel(formatShortTaskDate(project.dueDate, today, locale), overdue)}
                </span>
                <span aria-hidden="true">{formatShortTaskDate(project.dueDate, today, locale)}</span>
              </span>
            )}
            {quiet && (
              <span className="shrink-0 text-xs font-medium text-warn-ink">
                {m.projects.quiet}
              </span>
            )}
          </div>
        )}
      </Link>
    </li>
  );
}

export function ProjectList({
  projects,
  quietIds,
  today,
}: {
  projects: ProjectSummary[];
  quietIds: string[];
  today: string;
}) {
  const m = useMessages();
  const router = useRouter();
  const { notify } = useUndo();
  const [formOpen, setFormOpen] = useState(false);
  const [pausedOpen, setPausedOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);

  const courses = useSearchParams().get("tab") === "courses";
  const visible = projects.filter(p => p.course === courses);
  const courseCount = projects.filter(p => p.course).length;
  const quietSet = new Set(quietIds);
  const active = visible.filter((p) => p.status === "active");
  const paused = visible.filter((p) => p.status === "paused");
  const done = visible.filter((p) => p.status === "done");

  function handleCreated(project?: Project) {
    setFormOpen(false);
    notify(m.projects.created);
    if (project) {
      router.push(`/projects/${project.id}`);
    } else {
      router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between gap-3 border-b border-line pb-3">
        <h1 className="min-w-0 text-2xl font-bold tracking-tight text-ink">{m.projects.tab}</h1>
        <button
          type="button"
          className="button button-primary shrink-0 px-3 text-sm"
          onClick={() => setFormOpen(true)}
        >
          {courses ? m.projects.newCourse : m.projects.newProject}
        </button>
      </header>
      <div role="tablist" aria-label={m.projects.tab} className="flex rounded-xl border border-line bg-surface p-1">
        {[true, false].map(course => (
          <button
            key={String(course)}
            type="button"
            role="tab"
            id={course ? "courses-tab" : "projects-tab"}
            aria-selected={courses === course}
            aria-controls="project-list"
            tabIndex={courses === course ? 0 : -1}
            className="min-h-11 flex-1 cursor-pointer rounded-lg text-sm text-muted aria-selected:bg-surface-2 aria-selected:font-semibold aria-selected:text-accent"
            onClick={() => window.history.replaceState(null, "", course ? "/projects?tab=courses" : "/projects")}
            onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const first = event.key === "Home" || (event.key !== "End" && !course);
              const target = document.getElementById(first ? "courses-tab" : "projects-tab");
              target?.focus();
              target?.click();
            }}
          >
            {course ? m.projects.courses : m.projects.tab}
            <span className="ml-1 text-xs font-normal tabular-nums">{course ? courseCount : projects.length - courseCount}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id="project-list" aria-labelledby={courses ? "courses-tab" : "projects-tab"} className="space-y-3">
      {visible.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface px-4 py-5">
          <p className="text-sm text-muted">{courses ? m.projects.emptyCourses : m.projects.empty}</p>
        </div>
      ) : (
        <>
          <section>
            <h2 className="mb-1.5 text-sm font-semibold text-muted">{courses ? m.projects.learning : m.projects.activeSection}</h2>
            {active.length === 0 ? (
              <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
                {courses ? m.projects.noLearning : m.projects.noActive}
              </p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {active.map((project) => (
                  <ProjectRow
                    key={project.id}
                    project={project}
                    today={today}
                    quiet={quietSet.has(project.id)}
                  />
                ))}
              </ul>
            )}
          </section>

          {paused.length > 0 && (
            <section>
              <button
                type="button"
                aria-expanded={pausedOpen}
                onClick={() => setPausedOpen((v) => !v)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 text-left text-sm font-medium text-muted hover:bg-surface-2"
              >
                <span>{m.projects.pausedSection(paused.length)}</span>
                <ChevronIcon expanded={pausedOpen} />
              </button>
              {pausedOpen && (
                <ul className="mt-1.5 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                  {paused.map((project) => (
                    <ProjectRow
                      key={project.id}
                      project={project}
                      today={today}
                      quiet={false}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}

          {done.length > 0 && (
            <section>
              <button
                type="button"
                aria-expanded={doneOpen}
                onClick={() => setDoneOpen((v) => !v)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 text-left text-sm font-medium text-muted hover:bg-surface-2"
              >
                <span>{m.projects.doneSection(done.length)}</span>
                <ChevronIcon expanded={doneOpen} />
              </button>
              {doneOpen && (
                <ul className="mt-1.5 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                  {done.map((project) => (
                    <ProjectRow
                      key={project.id}
                      project={project}
                      today={today}
                      quiet={false}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      </div>
      <ProjectFormDialog
        initialCourse={courses}
        open={formOpen}
        today={today}
        onClose={() => setFormOpen(false)}
        onSaved={handleCreated}
      />
    </div>
  );
}
