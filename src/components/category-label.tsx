"use client";
import { useCategories } from "@/components/category-store";
import type { Category } from "@/lib/categories";
import type { ColorKey } from "@/lib/category-colors";

export const CATEGORY_COLOR_NAMES: Record<ColorKey, string> = {
  teal: "Xanh ngọc", blue: "Xanh dương", violet: "Tím", pink: "Hồng",
  red: "Đỏ", orange: "Cam", yellow: "Vàng", slate: "Xám",
};

export function CategoryLabel({ category, categoryId }: { category?: Pick<Category, "name" | "color"> | null; categoryId?: string | null }) {
  const categories = useCategories();
  category = category ?? categories.find(row => row.id === categoryId);
  if (!category) return null;
  return (
    <span className="inline-flex max-w-40 min-w-0 items-center gap-1.5 align-bottom text-xs text-muted" title={category.name}>
      <span aria-hidden="true" className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: `var(--cat-${category.color})` }} />
      <span className="truncate">{category.name}</span>
    </span>
  );
}
