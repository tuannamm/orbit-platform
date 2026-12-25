"use client";

import { useId, useRef, useState, useTransition } from "react";
import { addCategory, updateCategory, moveCategory, deleteCategory, restoreCategory } from "@/app/actions";
import { ActionAlert, type InlineError } from "@/components/action-alert";
import { SwipeRow } from "@/components/swipe-row";
import { CategoryFields } from "@/components/category-fields";
import { CATEGORY_COLOR_NAMES } from "@/components/category-label";
import { useUndo } from "@/components/undo-toast";
import { CATEGORY_LIMIT, type ColorKey } from "@/lib/category-colors";
import type { Category, CategoryUndo } from "@/lib/categories";
import { ACTION_ERROR, callTaskAction, type ActionResult } from "@/lib/tasks";


export function CategoryManager({ categories }: { categories: Category[] }) {
  const { notify } = useUndo();
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<ColorKey>("teal");
  const [error, setError] = useState<InlineError | null>(null);
  const [pending, startTransition] = useTransition();
  const flight = useRef(false);
  const draftId = useRef("");
  const editor = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  function reset() {
    setOpened(false);
    setEditing(null);
    draftId.current = "";
    setName("");
    setColor("teal");
    setError(null);
  }

  function run<T>(action: () => Promise<ActionResult<T>>, success: (data: T) => void) {
    if (flight.current) return;
    flight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await callTaskAction(action, ACTION_ERROR.save);
        if (!result.ok) {
          setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
          return;
        }
        success(("data" in result ? result.data : undefined) as T);
      } finally {
        flight.current = false;
      }
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData();
    form.set("name", name);
    form.set("color", color);
    if (!editing) {
      if (!draftId.current) draftId.current = crypto.randomUUID();
      form.set("id", draftId.current);
    }
    const save = async (): Promise<ActionResult> => editing
      ? updateCategory(editing.id, form)
      : addCategory(form).then(result => result.ok ? { ok: true } : result);
    run(save, () => {
      notify(editing ? "Đã cập nhật category." : "Đã thêm category.");
      reset();
    });
  }

  function offerUndo(undo: CategoryUndo) {
    notify("Đã xóa category. Các việc và lịch hẹn vẫn được giữ lại.", () => offerRestore(undo));
  }

  async function offerRestore(undo: CategoryUndo) {
    const result = await callTaskAction(() => restoreCategory(undo), ACTION_ERROR.save);
    if (!result.ok) {
      setError({ message: result.error, unauthenticated: result.code === "unauthenticated" });
      notify(result.error, () => offerRestore(undo), { unauthenticated: result.code === "unauthenticated" });
    } else {
      setError(null);
      notify("Đã khôi phục category.");
    }
  }

  return (
    <section id="categories" aria-labelledby={headingId} className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} ref={heading} tabIndex={-1} className="bloc-heading">Category</h2>
        <span className="text-sm text-muted">{categories.length}/{CATEGORY_LIMIT}</span>
      </div>
      {categories.length === 0 ? <p className="text-sm text-muted">Chưa có category. Bạn vẫn có thể thêm việc và lịch hẹn.</p> : (
        <ul className="divide-y divide-line">
          {categories.map(category => (
            <SwipeRow key={category.id} id={category.id} title={category.name} kind="category" onDelete={async () => {
              const result = await callTaskAction(() => deleteCategory(category.id), ACTION_ERROR.delete);
              if (!result.ok) return result;
              if (editing?.id === category.id) reset();
              offerUndo(result.data.undo);
              heading.current?.focus();
              return { ok: true };
            }}>
              <button type="button" aria-expanded={opened && editing?.id === category.id} className="flex min-h-11 w-full items-center gap-2 py-3 pr-12 text-left text-sm" disabled={pending} onClick={() => {
                setEditing(category); setOpened(true); setName(category.name); setColor(category.color); setError(null);
                requestAnimationFrame(() => { editor.current?.scrollIntoView({ block: "nearest" }); editor.current?.querySelector("input")?.focus(); });
              }}>
                <span aria-hidden="true" className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: `var(--cat-${category.color})` }} />
                <span className="wrap-anywhere">{category.name}</span><span className="sr-only">, {CATEGORY_COLOR_NAMES[category.color]}</span>
              </button>
            </SwipeRow>
          ))}
        </ul>
      )}
      {!opened && <button type="button" className="button" onClick={() => { reset(); setOpened(true); requestAnimationFrame(() => editor.current?.querySelector("input")?.focus()); }}>Thêm category</button>}
      {opened && <form ref={editor} onSubmit={submit} className="space-y-3 border-t border-line pt-4" aria-label={editing ? "Sửa category" : "Thêm category"}>
        <h3 className="font-medium">{editing ? "Sửa category" : "Thêm category"}</h3>
        <CategoryFields name={name} color={color} onName={setName} onColor={setColor} disabled={pending} />
        {error && <ActionAlert error={error} />}
        {categories.length >= CATEGORY_LIMIT && !editing && <p className="text-sm text-muted">Đã đủ 20 category. Bạn có thể sửa hoặc xóa một category.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="button button-primary" disabled={pending || (!editing && categories.length >= CATEGORY_LIMIT)}>{pending ? "Đang lưu…" : editing ? "Lưu category" : "Thêm category"}</button>
          <button type="button" className="button" disabled={pending} onClick={reset}>Đóng</button>
        </div>
        {editing && <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <button type="button" className="button" disabled={pending || categories[0]?.id === editing.id} onClick={() => run(() => moveCategory(editing.id, "up"), () => notify("Đã đổi thứ tự category."))}>Đưa lên</button>
          <button type="button" className="button" disabled={pending || categories.at(-1)?.id === editing.id} onClick={() => run(() => moveCategory(editing.id, "down"), () => notify("Đã đổi thứ tự category."))}>Đưa xuống</button>
          <button type="button" className="button text-danger" disabled={pending} onClick={() => run(() => deleteCategory(editing.id), data => { reset(); offerUndo(data.undo); })}>Xóa category</button>
        </div>}
      </form>}
    </section>
  );
}
