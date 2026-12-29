import { messagesFor } from "./i18n/messages.ts";
import type { Locale } from "./i18n/locale.ts";
import { and, eq, isNull, sql } from "drizzle-orm";
import { accountWrite, db } from "../db/index.ts";
import { categories, events, taskSeries, tasks, projects, habits } from "../db/schema.ts";
import { CATEGORY_LIMIT, CATEGORY_NAME_MAX, COLOR_KEYS } from "./category-colors.ts";
import { ACTION_ERROR, ValidationError, formatLogError, parseCategoryId, parseFormData, runDataAction } from "./tasks.ts";

export type Category = Pick<typeof categories.$inferSelect, "id" | "name" | "color" | "position">;
export type CategoryUndo = { category: Category; userId: string; version: string };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function getCategories(userId: string, client: Tx | typeof db = db): Promise<Category[]> {
  const { id, name, color, position } = categories;
  return client.select({ id, name, color, position }).from(categories)
    .where(eq(categories.userId, userId)).orderBy(position, id);
}

export async function createDefaultCategories(userId: string, locale: Locale = "en", client: Tx | typeof db = db) {
  await client.insert(categories).values([
    { userId, name: messagesFor(locale).categories.work, color: "blue", position: 0 },
    { userId, name: messagesFor(locale).categories.sideProjects, color: "teal", position: 1 },
    { userId, name: messagesFor(locale).categories.learning, color: "violet", position: 2 },
    { userId, name: messagesFor(locale).categories.home, color: "orange", position: 3 },
  ]).onConflictDoNothing();
}

function own(userId: string, id: string) {
  return and(eq(categories.userId, userId), eq(categories.id, id));
}

export async function checkCategory(tx: Tx, userId: string, id?: string | null) {
  if (!id) return;
  const [row] = await tx.select({ id: categories.id }).from(categories).where(own(userId, id)).for("key share");
  if (!row) throw new ValidationError("categoryNotFound");
}

function fields(raw: unknown, color: unknown) {
  const name = typeof raw === "string" ? raw.trim().normalize() : "";
  if (!name || [...name].length > CATEGORY_NAME_MAX) throw new ValidationError("categoryNameLength");
  const key = COLOR_KEYS.find(key => key === color);
  if (!key) throw new ValidationError("colorInvalid");
  return { name, color: key };
}

function parseFields(form: FormData) {
  const data = parseFormData(form);
  return fields(data.get("name"), data.get("color"));
}

export function createCategoryActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
}) {
  function change<T>(write: (tx: Tx, userId: string, rows: Category[]) => Promise<T>) {
    return runDataAction({
      parse: () => undefined,
      getUser: deps.getUser,
      fallbackError: ACTION_ERROR.save,
      onError: error => console.error(formatLogError("category", error)),
      run: async ({ id }) => {
        const result = await accountWrite(id, async tx => {
          // Serialize the count and position decisions even when the list is empty.
          return write(tx, id, await getCategories(id, tx));
        });
        deps.revalidate();
        return result;
      },
    });
  }

  function find(rows: Category[], id: string) {
    const valid = parseCategoryId(id);
    const row = rows.find(row => row.id === valid);
    if (!row) throw new ValidationError("categoryNotFound");
    return row;
  }

  function validate(rows: Category[], name: string, editing?: string) {
    if (!editing && rows.length >= CATEGORY_LIMIT) throw new ValidationError("categoryLimit");
    if (rows.some(row => row.id !== editing && row.name.toLowerCase() === name.toLowerCase())) {
      throw new ValidationError("categoryDuplicate");
    }
  }

  return {
    addCategory(form: FormData) {
      return change(async (tx, userId, rows) => {
        const data = parseFormData(form);
        const id = parseCategoryId(data.get("id"));
        const existing = id && rows.find(row => row.id === id);
        if (existing) return { category: existing };
        const values = parseFields(data);
        validate(rows, values.name);
        const [category] = await tx.insert(categories)
          .values({ ...(id && { id }), userId, ...values, position: (rows.at(-1)?.position ?? -1) + 1 })
          .onConflictDoNothing({ target: categories.id })
          .returning({ id: categories.id, name: categories.name, color: categories.color, position: categories.position });
        if (!category) throw new Error("Duplicate id");
        return { category };
      });
    },
    updateCategory(id: string, form: FormData) {
      return change(async (tx, userId, rows) => {
        const row = find(rows, id);
        const values = parseFields(form);
        validate(rows, values.name, row.id);
        await tx.update(categories).set(values).where(own(userId, row.id));
        return undefined;
      });
    },
    moveCategory(id: string, direction: "up" | "down") {
      return change(async (tx, userId, rows) => {
        if (direction !== "up" && direction !== "down") throw new ValidationError("directionInvalid");
        const row = find(rows, id);
        const adjacent = rows[rows.indexOf(row) + (direction === "up" ? -1 : 1)];
        if (adjacent) {
          await tx.update(categories).set({ position: adjacent.position }).where(own(userId, row.id));
          await tx.update(categories).set({ position: row.position }).where(own(userId, adjacent.id));
        }
        return undefined;
      });
    },
    deleteCategory(id: string) {
      return change(async (tx, userId, rows) => {
        const category = find(rows, id);
        // A later category edit clears this marker. Unrelated edits keep undo available.
        const version = crypto.randomUUID();
        await tx.select({ id: categories.id }).from(categories).where(own(userId, category.id)).for("update");
        for (const table of [projects, taskSeries, tasks, events, habits]) {
          await tx.update(table).set({ categoryId: null, categoryUndoId: version })
            .where(and(eq(table.userId, userId), eq(table.categoryId, category.id)));
        }
        await tx.delete(categories).where(own(userId, category.id));
        return { undo: { category, userId, version } };
      });
    },
    restoreCategory(undo: CategoryUndo) {
      return change(async (tx, userId, rows) => {
        if (undo?.userId !== userId || !parseCategoryId(undo.version)) {
          throw new ValidationError("undoInvalid");
        }
        const id = parseCategoryId(undo.category?.id);
        const { name, color, position } = undo.category;
        if (!id || !Number.isInteger(position) || position < 0 || position > 2147483646) throw new ValidationError("undoInvalid");
        const values = fields(name, color);
        validate(rows, values.name);
        if (rows.some(row => row.position === position)) {
          await tx.update(categories).set({ position: sql`${categories.position} + 1` })
            .where(and(eq(categories.userId, userId), sql`${categories.position} >= ${position}`));
        }
        await tx.insert(categories).values({ id, userId, position, ...values });
        for (const table of [projects, taskSeries, tasks, events, habits]) {
          await tx.update(table).set({ categoryId: id, categoryUndoId: null }).where(and(
            eq(table.userId, userId), isNull(table.categoryId), eq(table.categoryUndoId, undo.version),
          ));
        }
        return undefined;
      });
    },
  };
}
