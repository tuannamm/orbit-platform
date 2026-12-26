export function ProjectLabel({ name }: { name?: string | null }) {
  if (!name) return null;
  return <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-sm font-normal text-muted">
    <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></svg>
    <span className="min-w-0 wrap-anywhere">{name}</span>
  </span>;
}
