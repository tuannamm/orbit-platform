"use client";

import { EmptyState } from "@/components/empty-state";
import { PageTabs } from "@/components/page-tabs";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { useCategories } from "@/components/category-store";
import { useProjectChoices } from "./project-store";
import { ProjectRows } from "@/components/project-rows";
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
    <>
      <ProjectFrame projects={projects} courses={courses} onCreate={() => setFormOpen(true)}>
      {visible.length === 0 ? (
        <EmptyState label={courses ? m.projects.emptyCourses : m.projects.empty} />
      ) : (
        <>
          <section>
            <h2 className="mb-1.5 text-sm font-semibold text-muted">{courses ? m.projects.learning : m.projects.activeSection}</h2>
            {active.length === 0 ? (
              <EmptyState label={courses ? m.projects.noLearning : m.projects.noActive} />
            ) : (
              <ProjectRows projects={active}>{project => <ProjectRow project={project} today={today} quiet={quietSet.has(project.id)} />}</ProjectRows>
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
                <div className="mt-1.5"><ProjectRows projects={paused}>{project => <ProjectRow project={project} today={today} quiet={false} />}</ProjectRows></div>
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
                <div className="mt-1.5"><ProjectRows projects={done}>{project => <ProjectRow project={project} today={today} quiet={false} />}</ProjectRows></div>
              )}
            </section>
          )}
        </>
      )}
      </ProjectFrame>
      <ProjectFormDialog
        initialCourse={courses}
        open={formOpen}
        today={today}
        onClose={() => setFormOpen(false)}
        onSaved={handleCreated}
      />
    </>
  );
}

function ProjectFrame({ projects, courses, onCreate, children }: {
  projects: { course: boolean }[];
  courses: boolean;
  onCreate?: () => void;
  children: ReactNode;
}) {
  const m = useMessages();
  const courseCount = projects.filter(p => p.course).length;
  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between gap-3 border-b border-line pb-3">
        <h1 className="min-w-0 text-2xl font-bold tracking-tight text-ink">{m.projects.tab}</h1>
        <button
          type="button"
          className="button button-primary shrink-0 px-3 text-sm"
          disabled={!onCreate}
          onClick={onCreate}
        >
          {courses ? m.projects.newCourse : m.projects.newProject}
        </button>
      </header>
      <PageTabs label={m.projects.tab} tabs={[
        { id: "projects", label: <>{m.projects.tab} <span className="text-xs font-normal tabular-nums">{projects.length - courseCount}</span></> },
        { id: "courses", label: <>{m.projects.courses} <span className="text-xs font-normal tabular-nums">{courseCount}</span></> },
      ]}>
        {children}
      </PageTabs>
    </div>
  );
}

export function ProjectListLoading() {
  const m = useMessages();
  const projects = useProjectChoices();
  const courses = useSearchParams().get("tab") === "courses";
  return (
    <ProjectFrame projects={projects} courses={courses}>
      {projects.some(p => p.course === courses)
        ? <div role="status" className="h-20 animate-pulse rounded-xl bg-surface"><span className="sr-only">{m.AppProjectsLoading.loading}</span></div>
        : <EmptyState label={courses ? m.projects.emptyCourses : m.projects.empty} />}
    </ProjectFrame>
  );
}
