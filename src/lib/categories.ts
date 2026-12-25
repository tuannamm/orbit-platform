import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { categories, events, tasks, user } from "../db/schema.ts";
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

export async function createDefaultCategories(userId: string) {
  await db.insert(categories).values([
    { userId, name: "Công ty", color: "blue", position: 0 },
    { userId, name: "Dự án riêng", color: "teal", position: 1 },
    { userId, name: "Học tập", color: "violet", position: 2 },
    { userId, name: "Nhà cửa", color: "orange", position: 3 },
  ]).onConflictDoNothing();
}

function own(userId: string, id: string) {
  return and(eq(categories.userId, userId), eq(categories.id, id));
}

export async function checkCategory(tx: Tx, userId: string, id?: string | null) {
  if (!id) return;
  const [row] = await tx.select({ id: categories.id }).from(categories).where(own(userId, id)).for("key share");
  if (!row) throw new ValidationError("Không tìm thấy danh mục.");
}

function fields(raw: unknown, color: unknown) {
  const name = typeof raw === "string" ? raw.trim().normalize() : "";
  if (!name || [...name].length > CATEGORY_NAME_MAX) throw new ValidationError("Tên danh mục cần từ 1 đến 40 ký tự.");
  const key = COLOR_KEYS.find(key => key === color);
  if (!key) throw new ValidationError("Màu không hợp lệ.");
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
        const result = await db.transaction(async tx => {
          // Serialize the count and position decisions even when the list is empty.
          await tx.select({ id: user.id }).from(user).where(eq(user.id, id)).for("update");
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
    if (!row) throw new ValidationError("Không tìm thấy danh mục.");
    return row;
  }

  function validate(rows: Category[], name: string, editing?: string) {
    if (!editing && rows.length >= CATEGORY_LIMIT) throw new ValidationError("Bạn có thể tạo tối đa 20 danh mục.");
    if (rows.some(row => row.id !== editing && row.name.toLowerCase() === name.toLowerCase())) {
      throw new ValidationError("Tên danh mục đã có.");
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
        if (direction !== "up" && direction !== "down") throw new ValidationError("Hướng không hợp lệ.");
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
        for (const table of [tasks, events]) {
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
          throw new ValidationError("Không thể hoàn tác.");
        }
        const id = parseCategoryId(undo.category?.id);
        const { name, color, position } = undo.category;
        if (!id || !Number.isInteger(position) || position < 0 || position > 2147483646) throw new ValidationError("Không thể hoàn tác.");
        const values = fields(name, color);
        validate(rows, values.name);
        if (rows.some(row => row.position === position)) {
          await tx.update(categories).set({ position: sql`${categories.position} + 1` })
            .where(and(eq(categories.userId, userId), sql`${categories.position} >= ${position}`));
        }
        await tx.insert(categories).values({ id, userId, position, ...values });
        for (const table of [tasks, events]) {
          await tx.update(table).set({ categoryId: id, categoryUndoId: null }).where(and(
            eq(table.userId, userId), isNull(table.categoryId), eq(table.categoryUndoId, undo.version),
          ));
        }
        return undefined;
      });
    },
  };
}
