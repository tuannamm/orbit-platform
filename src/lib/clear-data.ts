import { and, count, eq, isNull } from "drizzle-orm";
import { accountWrite, db } from "../db/index.ts";
import { categories, events, taskSeries, tasks, projects, userSettings } from "../db/schema.ts";
import { createDefaultCategories } from "./categories.ts";
import { resolveLocale } from "./i18n/locale.ts";
import { formatLogError, runDataAction } from "./tasks.ts";

export function createClearDataActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
}) {
  const common = {
    parse: () => undefined,
    getUser: deps.getUser,
    onError: (error: unknown) => console.error(formatLogError("clearData", error)),
  };
  return {
    counts() {
      return runDataAction({
        ...common,
        fallbackError: "load",
        run: async ({ id }) => {
          const [[taskCount], [eventCount], [projectCount]] = await Promise.all([
            db.select({ value: count() }).from(tasks).where(and(eq(tasks.userId, id), isNull(tasks.deletedAt))),
            db.select({ value: count() }).from(events).where(and(eq(events.userId, id), isNull(events.deletedAt))),
            db.select({ value: count() }).from(projects).where(and(eq(projects.userId, id), isNull(projects.deletedAt))),
          ]);
          return { tasks: taskCount.value, appointments: eventCount.value, projects: projectCount.value };
        },
      });
    },
    clear() {
      return runDataAction({
        ...common,
        fallbackError: "clearDataFailed",
        run: async ({ id }) => {
          await accountWrite(id, async tx => {
            // Match category writes: lock the account, then categories, before item rows.
            await tx.select({ id: categories.id }).from(categories).where(eq(categories.userId, id)).for("update");
            await tx.select({ id: projects.id }).from(projects).where(eq(projects.userId, id)).for("update");
            const [settings] = await tx.select({ locale: userSettings.locale }).from(userSettings).where(eq(userSettings.userId, id));
            await tx.delete(tasks).where(eq(tasks.userId, id));
            await tx.delete(taskSeries).where(eq(taskSeries.userId, id));
            // Event cancellations are removed by the existing foreign-key cascade.
            await tx.delete(events).where(eq(events.userId, id));
            await tx.delete(projects).where(eq(projects.userId, id));
            await tx.delete(categories).where(eq(categories.userId, id));
            await createDefaultCategories(id, resolveLocale(settings?.locale), tx);
          });
          deps.revalidate();
        },
      });
    },
  };
}
