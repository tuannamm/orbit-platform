"use client";

import { useMessages } from "@/lib/i18n/provider";
import { useProjectChoices } from "./project-store";

export function ProjectLabel({ projectId, name, compact = false }: { compact?: boolean; projectId?: string | null; name?: string | null }) {
  const m = useMessages();
  const course = useProjectChoices().find(project => project.id === projectId)?.course;
  if (!name) return null;
  return <span className="inline-flex min-w-0 max-w-full items-start gap-1 text-sm font-normal text-muted">
    <svg className={`size-3.5 shrink-0 text-accent ${compact ? "self-center" : "mt-[3px]"}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {course ? <path d="m2 9 10-5 10 5-10 5L2 9Zm4 2.5V17c3 3 9 3 12 0v-5.5M22 9v6" />
        : <path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />}
    </svg>
    <span className={compact ? "truncate" : "min-w-0 wrap-anywhere"} title={compact ? name : undefined}><span className={compact ? "sr-only" : "font-medium"}>{course ? m.projects.course : m.projects.regular} · </span>{name}</span>
  </span>;
}
