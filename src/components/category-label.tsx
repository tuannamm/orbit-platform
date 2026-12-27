"use client";
import { useMessages } from "@/lib/i18n/provider";
import { useCategories } from "@/components/category-store";
import type { Category } from "@/lib/categories";
import type { ColorKey } from "@/lib/category-colors";

export function useCategoryColorNames(): Record<ColorKey, string> {
  const m = useMessages();
  return { teal: m.categoryLabel.teal, blue: m.categoryLabel.blue, violet: m.categoryLabel.violet, pink: m.categoryLabel.pink, red: m.categoryLabel.red, orange: m.labels.orange, yellow: m.categoryLabel.yellow, slate: m.categoryLabel.slate };
}

export function CategoryLabel({ category, categoryId }: { category?: Pick<Category, "name" | "color"> | null; categoryId?: string | null }) {
  const categories = useCategories();
  category = category ?? categories.find(row => row.id === categoryId);
  if (!category) return null;
  return (
    <span className="inline-flex max-w-40 min-w-0 items-center gap-1.5 align-bottom text-sm text-muted" title={category.name}>
      <span aria-hidden="true" className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: `var(--cat-${category.color})` }} />
      <span className="truncate">{category.name}</span>
    </span>
  );
}
