/** An empty list shows an empty tray. The words stay for screen readers only. */
export function EmptyState({ label, compact = false }: { label: string; compact?: boolean }) {
  return <div className={`flex justify-center text-quiet ${compact ? "py-3" : "py-8"}`}>
    <svg className={compact ? "size-7" : "size-11"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 13h5l1.5 2.5h5L16 13h5" />
      <path d="M6 5h12l3 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5l3-8Z" />
    </svg>
    <p className="sr-only">{label}</p>
  </div>;
}
