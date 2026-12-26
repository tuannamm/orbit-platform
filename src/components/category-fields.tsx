"use client";

import { useMessages } from "@/lib/i18n/provider";

import { useId } from "react";
import { useCategoryColorNames } from "@/components/category-label";
import { CATEGORY_NAME_MAX, COLOR_KEYS, type ColorKey } from "@/lib/category-colors";

export function CategoryFields({ name, color, onName, onColor, disabled }: {
  name: string; color: ColorKey; onName: (value: string) => void;
  onColor: (value: ColorKey) => void; disabled: boolean;
}) {
  const m = useMessages();
  const colorNames = useCategoryColorNames();
  const id = useId();
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={id} className="block text-sm font-medium">{m.categoryFields.name}</label>
        <input id={id} name="name" className="field" value={name} onChange={event => onName(event.target.value)} required maxLength={CATEGORY_NAME_MAX} disabled={disabled} autoComplete="off" />
      </div>
      <fieldset disabled={disabled}>
        <legend className="mb-2 text-sm font-medium">{m.categoryFields.color}</legend>
        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:grid-cols-4">
          {COLOR_KEYS.map(key => (
            <label key={key} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2 py-2 text-sm ${color === key ? "border-accent bg-surface-2" : "border-line"}`}>
              <input type="radio" name={`${id}-color`} value={key} checked={color === key} onChange={() => onColor(key)} className="size-4 shrink-0 accent-accent" />
              <span aria-hidden="true" className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: `var(--cat-${key})` }} />
              <span>{colorNames[key]}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

