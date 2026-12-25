"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useCategories } from "@/components/category-store";
import { addCategory } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { CategoryFields } from "@/components/category-fields";
import { CATEGORY_COLOR_NAMES } from "@/components/category-label";
import { useUndo } from "@/components/undo-toast";
import type { Category } from "@/lib/categories";
import { CATEGORY_LIMIT, COLOR_KEYS, type ColorKey } from "@/lib/category-colors";
import { ACTION_ERROR, callTaskAction } from "@/lib/tasks";

export function CategoryPicker({ categories: suppliedCategories, value, onChange, disabled = false }: {
  categories?: Category[];
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const sharedCategories = useCategories();
  const categories = suppliedCategories ?? sharedCategories;
  const id = useId();
  const { notify } = useUndo();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<ColorKey>("teal");
  const [created, setCreated] = useState<Category | null>(null);
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();
  const draftId = useRef("");
  const flight = useRef(false);
  const restoreFocus = useRef(false);
  const picker = useRef<HTMLSelectElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  const options = created && !categories.some(category => category.id === created.id) ? [...categories, created] : categories;
  const selected = options.find(category => category.id === value);

  useEffect(() => {
    if (!pending && restoreFocus.current) {
      restoreFocus.current = false;
      picker.current?.focus();
    }
  }, [pending]);

  function open() {
    if (!draftId.current) {
      setColor(COLOR_KEYS.find(key => !categories.some(category => category.color === key)) ?? COLOR_KEYS[0]);
    }
    setAdding(true);
    setError(null);
    requestAnimationFrame(() => fields.current?.querySelector("input")?.focus());
  }

  function save() {
    if (flight.current || disabled || categories.length >= CATEGORY_LIMIT) return;
    const input = fields.current?.querySelector("input");
    if (!input?.reportValidity()) return;
    if (!draftId.current) draftId.current = crypto.randomUUID();
    const form = new FormData();
    form.set("id", draftId.current);
    form.set("name", name);
    form.set("color", color);
    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(() => addCategory(form), ACTION_ERROR.save);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        setCreated(result.data.category);
        onChange(result.data.category.id);
        setAdding(false);
        setName("");
        draftId.current = "";
        notify("Đã thêm category.");
        restoreFocus.current = true;
      } finally {
        flight.current = false;
      }
    });
  }

  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">Category</label>
      <div className="flex min-w-0 items-center gap-2">
        {selected && <span aria-hidden="true" className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: `var(--cat-${selected.color})` }} />}
        <select ref={picker} id={id} name="categoryId" className="field min-w-0" value={value ?? ""} disabled={disabled || pending} onChange={event => {
          if (event.target.value === "add-category") {
            event.target.value = value ?? "";
            open();
          } else onChange(event.target.value || null);
        }}>
          <option value="">Không có category</option>
          {value && !selected && <option value={value}>Category không còn tồn tại</option>}
          {options.map(category => <option key={category.id} value={category.id}>{category.name} ({CATEGORY_COLOR_NAMES[category.color]})</option>)}
          <option value="add-category">Thêm category</option>
        </select>
      </div>
      {adding && (
        <div ref={fields} className="space-y-3 border-y border-line py-3" onKeyDown={event => {
          if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            event.stopPropagation();
            save();
          }
        }}>
          <h3 className="text-sm font-medium">Thêm category</h3>
          <CategoryFields name={name} color={color} onName={setName} onColor={setColor} disabled={disabled || pending} />
          {error && <ActionAlert error={error} />}
          {categories.length >= CATEGORY_LIMIT && <p className="text-sm text-muted">Đã đủ 20 category. Hãy quản lý category để xóa hoặc sửa.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button button-primary" disabled={disabled || pending || categories.length >= CATEGORY_LIMIT} onClick={save}>{pending ? "Đang lưu…" : "Thêm category"}</button>
            <button type="button" className="button" disabled={pending} onClick={() => { setAdding(false); picker.current?.focus(); }}>Hủy</button>
          </div>
        </div>
      )}
      <a href="/settings#categories" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm text-accent underline underline-offset-4">
        Quản lý category<span className="sr-only"> (mở tab mới, giữ bản nháp ở tab này)</span>
      </a>
    </div>
  );
}
