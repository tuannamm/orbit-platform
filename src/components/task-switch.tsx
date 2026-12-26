import type { ReactNode } from "react";

export function TaskSwitch({ children, checked, disabled, onChange }: {
  children: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold text-ink">
    <span>{children}</span>
    <span className="relative inline-flex h-7 w-12 shrink-0 items-center">
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span aria-hidden="true" className="h-7 w-12 rounded-full border border-line bg-surface-2 peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent" />
      <span aria-hidden="true" className="pointer-events-none absolute left-1 size-5 rounded-full bg-muted transition-transform peer-checked:translate-x-5 peer-checked:bg-on-accent" />
    </span>
  </label>;
}
