import { validLessons } from "./course.ts";
import { and, eq, getTableColumns, gt, isNull, max, or, sql } from "drizzle-orm";
import { accountWrite, db, type Tx } from "../db/index.ts";
import { projects, projectStages as stages, taskSeries, tasks, type Task } from "../db/schema.ts";
import { checkCategory } from "./categories.ts";
import { PURGING_TASK_SENTINEL } from "./files.ts";
import { scheduleUser } from "./reminders.ts";
import { addDays } from "./schedule.ts";
import { collapseSeriesTasks, countsInProjectProgress } from "./series.ts";
import {
  ValidationError, formatLogError, localDate, parseCategoryId, parseDate, parseFormData, parseProjectId,
  parseTitle, parseTaskId, runDataAction, type TaskPatch,
} from "./tasks.ts";

export const projectColumns = {
  course: projects.course, id: projects.id, name: projects.name, goal: projects.goal, categoryId: projects.categoryId,
  dueDate: projects.dueDate, position: projects.position, status: projects.status,
  createdAt: projects.createdAt, completedAt: projects.completedAt, statusChangedAt: projects.statusChangedAt,
};
export const taskColumns = {
  ...getTableColumns(tasks),
  projectName: sql<string | null>`(select p.name from projects p where p.id = tasks.project_id and p.deleted_at is null)`,
  repeatsWeekly: sql<boolean>`exists (select 1 from task_series s where s.id = tasks.series_id and s.stopped_at is null)`,
  fileCount: sql<number>`(select count(*)::int from task_files f where f.task_id = tasks.id and f.status = 'ready' and f.deleted_at is null)`,
};
export type Project = Pick<typeof projects.$inferSelect, keyof typeof projectColumns>;
export type Stage = typeof stages.$inferSelect;
export type Progress = { done: number; total: number };
export type ProjectSummary = Project & { progress: Progress; nextTask: Task | null };
export type ProjectDetail = ProjectSummary & {
  openTaskCount: number;
  stages: (Stage & { progress: Progress; tasks: Task[] })[];
  unstaged: Task[];
  unstagedProgress: Progress;
};
export type OpenTaskChoice = "detach" | "delete";
export type ProjectUndo = { id: string; version: string };

function activeRows(userId: string) {
  return and(eq(projects.userId, userId), isNull(projects.deletedAt));
}

function progress(rows: Task[], today: string): Progress {
  const counted = rows.filter(row => countsInProjectProgress(row, today));
  return { done: counted.filter(row => row.completedAt).length, total: counted.length };
}

const taskOrder = [stages.position, tasks.projectPosition, tasks.createdAt, tasks.id];
const projectOrder = [projects.position, projects.id];

async function readProjects(userId: string, id?: string, today = localDate(), regularOnly = false) {
  return db.transaction(async tx => {
    const filter = and(activeRows(userId), regularOnly ? eq(projects.course, false) : undefined, id ? eq(projects.id, id) : undefined);
    const rows = await tx.select(projectColumns).from(projects).where(filter)
      .orderBy(sql`case ${projects.status} when 'active' then 0 when 'paused' then 1 else 2 end`, ...projectOrder);
    const stageRows = !id ? [] : await tx.select(getTableColumns(stages)).from(stages)
      .innerJoin(projects, eq(stages.projectId, projects.id)).where(filter).orderBy(stages.position, stages.id);
    const items = await tx.select({ ...taskColumns, projectName: projects.name }).from(tasks)
      .innerJoin(projects, eq(tasks.projectId, projects.id)).leftJoin(stages, eq(tasks.stageId, stages.id))
      .where(and(filter, isNull(tasks.deletedAt))).orderBy(...taskOrder);
    const byProject = Map.groupBy(items, item => item.projectId);
    const byStage = Map.groupBy(id ? items : [], item => item.stageId);
    const summaries = rows.map(row => {
      const all = byProject.get(row.id) ?? [];
      const visible = collapseSeriesTasks(all, today);
      return { ...row, progress: progress(all, today), nextTask: visible.find(task => !task.completedAt) ?? null };
    });
    const detail = id && summaries.length ? (() => {
      const all = byProject.get(summaries[0].id) ?? [];
      const unstagedAll = byStage.get(null) ?? [];
      return {
        ...summaries[0],
        openTaskCount: all.filter(task => !task.completedAt).length,
        stages: stageRows.map(stage => {
          const stageAll = byStage.get(stage.id) ?? [];
          return { ...stage, tasks: collapseSeriesTasks(stageAll, today), progress: progress(stageAll, today) };
        }),
        unstaged: collapseSeriesTasks(unstagedAll, today),
        unstagedProgress: progress(unstagedAll, today),
      };
    })() : null;
    return { summaries, detail };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function getProjects(userId: string, today = localDate()): Promise<ProjectSummary[]> {
  return (await readProjects(userId, undefined, today)).summaries;
}

export async function regularProgress(userId: string, today: string) {
  const { summaries } = await readProjects(userId, undefined, today, true);
  return summaries.map(({ id, name, status, progress, nextTask }) => ({
    id, name, status, ...progress, nextTitle: nextTask?.title ?? null,
  }));
}

export async function getProject(userId: string, id: string, today = localDate()): Promise<ProjectDetail | null> {
  return (await readProjects(userId, requiredId(id), today)).detail;
}

export async function courseForTask(tx: Tx, userId: string, taskId: string) {
  const [course] = await tx.select({ id: projects.id }).from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId), eq(projects.userId, userId), eq(projects.course, true)));
  return course?.id;
}

export async function getCalendarTasks(userId: string, today = localDate()) {
  const rows = await db.select({
    id: tasks.id, title: tasks.title, projectId: projects.id, stage: stages.name,
    plannedDate: tasks.plannedDate, startTime: tasks.startTime, videoSeconds: tasks.videoSeconds,
    seriesId: tasks.seriesId, seriesDate: tasks.seriesDate, completedAt: tasks.completedAt, dueDate: tasks.dueDate,
  }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).leftJoin(stages, eq(tasks.stageId, stages.id))
    .where(and(activeRows(userId), eq(tasks.userId, userId), sql`${projects.status} <> 'done'`,
      isNull(tasks.completedAt), isNull(tasks.deletedAt)))
    .orderBy(...projectOrder, ...taskOrder);
  return collapseSeriesTasks(rows, today).map(({ id, title, projectId, stage, plannedDate, videoSeconds }) =>
    ({ id, title, projectId, stage, plannedDate, videoSeconds }));
}

export async function getCalendarTask(userId: string, projectId: string, id: string) {
  const [task] = await db.select(taskColumns).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(activeRows(userId), eq(projects.id, requiredId(projectId)), sql`${projects.status} <> 'done'`,
      eq(tasks.userId, userId), eq(tasks.id, parseTaskId(id)), isNull(tasks.completedAt), isNull(tasks.deletedAt)));
  return task ?? null;
}

export async function projectSuggestions(userId: string, day: string): Promise<Task[]> {
  return db.selectDistinctOn(projectOrder, { ...taskColumns, projectName: projects.name }).from(projects)
    .innerJoin(tasks, eq(tasks.projectId, projects.id)).leftJoin(stages, eq(tasks.stageId, stages.id))
    .where(and(activeRows(userId), eq(projects.status, "active"), isNull(tasks.completedAt),
      isNull(tasks.deletedAt), isNull(tasks.plannedDate), or(isNull(tasks.dueDate), gt(tasks.dueDate, day))))
    .orderBy(...projectOrder, ...taskOrder).limit(5);
}

export function quietProjects(userId: string, today: string): Promise<Project[]> {
  const cutoff = addDays(today, -7);
  return db.select(projectColumns).from(projects).where(and(activeRows(userId), eq(projects.status, "active"),
    sql`(greatest(${projects.createdAt}, ${projects.statusChangedAt}) at time zone 'Asia/Ho_Chi_Minh')::date <= ${cutoff}`,
    sql`not exists (select 1 from tasks t where t.project_id = projects.id and t.deleted_at is null and (
      (t.completed_at at time zone 'Asia/Ho_Chi_Minh')::date > ${cutoff}
      or (t.planned_date > ${cutoff} and (t.completed_at is null or t.planned_date <= ${today}))))`,
  )).orderBy(...projectOrder);
}

function requiredId(value: unknown) {
  const id = parseProjectId(value);
  if (!id) throw new ValidationError("projectInvalid");
  return id;
}

const version = sql<string>`xmin::text`;

async function lock(tx: Tx, userId: string, id: string, deleted = false) {
  const [row] = await tx.select({ ...getTableColumns(projects), version }).from(projects)
    .where(and(eq(projects.id, requiredId(id)), eq(projects.userId, userId),
      deleted ? undefined : isNull(projects.deletedAt))).for("update");
  if (!row) throw new ValidationError("projectInvalid");
  return row;
}

function stageList(tx: Tx, projectId: string) {
  return tx.select().from(stages).where(eq(stages.projectId, projectId)).orderBy(stages.position, stages.id);
}

function findStage(rows: Stage[], id: string) {
  const valid = requiredId(id);
  const row = rows.find(stage => stage.id === valid);
  if (!row) throw new ValidationError("projectInvalid");
  return row;
}

export async function assignment(tx: Tx, userId: string, patch: TaskPatch, existing?: Task) {
  if (!existing && patch.videoSeconds && !patch.projectId) throw new ValidationError("projectInvalid");
  if (patch.projectId === undefined && patch.stageId === undefined && !(patch.dueDate && existing?.projectId)) return {};
  const projectId = patch.projectId === undefined ? existing?.projectId ?? null : patch.projectId;
  if (existing?.projectId && projectId !== existing.projectId) throw new ValidationError("taskProjectLocked");
  const stageId = patch.stageId !== undefined ? patch.stageId
    : projectId === existing?.projectId ? existing?.stageId ?? null : null;
  if (!projectId) {
    if (stageId) throw new ValidationError("projectInvalid");
    return { projectId, stageId, projectPosition: 0 };
  }
  const project = await lock(tx, userId, projectId);
  if (!existing && patch.videoSeconds && !project.course) throw new ValidationError("projectInvalid");
  const deadline = project.course ? { dueDate: null } : {};
  if (existing?.projectId === projectId && existing.stageId === stageId) return deadline;
  if (stageId) findStage(await stageList(tx, projectId), stageId);
  const [last] = await tx.select({ position: max(tasks.projectPosition) }).from(tasks)
    .where(and(eq(tasks.projectId, projectId), stageId ? eq(tasks.stageId, stageId) : isNull(tasks.stageId)));
  return { ...deadline, projectId, stageId, projectPosition: (last.position ?? -1) + 1,
    ...(!existing && patch.categoryId === undefined && { categoryId: project.categoryId }) };
}

function name(raw: unknown) {
  const value = typeof raw === "string" ? raw.trim().normalize() : "";
  if (!value || [...value].length > 80) throw new ValidationError("projectNameLength");
  return value;
}

function fields(form: FormData) {
  const data = parseFormData(form);
  const raw = data.get("goal") ?? "";
  if (typeof raw !== "string" || [...raw.trim()].length > 300) throw new ValidationError("projectGoalLength");
  return { name: name(data.get("name")), goal: raw.trim(), categoryId: parseCategoryId(data.get("categoryId")),
    dueDate: parseDate(data.get("dueDate") ?? "") };
}

export function createProjectActions(deps: {
  getUser: () => Promise<{ id: string } | null | undefined>;
  revalidate: () => void;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  function change<T>(write: (tx: Tx, userId: string) => Promise<T>) {
    return runDataAction({
      parse: () => undefined, getUser: deps.getUser, fallbackError: "save",
      onError: error => console.error(formatLogError("project", error)),
      run: async ({ id }) => {
        const result = await accountWrite(id, tx => write(tx, id));
        deps.revalidate();
        return result;
      },
    });
  }

  function status(id: string, next: "active" | "paused") {
    return change(async (tx, userId) => {
      const row = await lock(tx, userId, id);
      if (row.status === next || (next === "paused" && row.status !== "active")) throw new ValidationError("projectStatus");
      await tx.update(projects).set({ status: next, statusChangedAt: now(), completedAt: null, undo: null })
        .where(eq(projects.id, row.id));
      return undefined;
    });
  }

  function close(id: string, deleting: boolean, choice?: OpenTaskChoice) {
    return change(async (tx, userId) => {
      const row = await lock(tx, userId, id);
      if (!deleting && row.status === "done") throw new ValidationError("projectStatus");
      const activeSeriesFilter = and(eq(taskSeries.userId, userId), eq(taskSeries.projectId, row.id), isNull(taskSeries.stoppedAt));
      const activeSeries = await tx.select({ id: taskSeries.id, stageId: taskSeries.stageId })
        .from(taskSeries).where(activeSeriesFilter).for("update");
      const open = and(eq(tasks.projectId, row.id), isNull(tasks.completedAt), isNull(tasks.deletedAt));
      const affected = await tx.select({ id: tasks.id, stageId: tasks.stageId, projectPosition: tasks.projectPosition })
        .from(tasks).where(open).for("update");
      if (affected.length && choice !== "detach" && choice !== "delete") {
        throw new ValidationError("projectOpenTasks", { count: affected.length });
      }
      const at = now();
      if (affected.length) await tx.update(tasks).set(choice === "delete" ? { deletedAt: at }
        : { projectId: null, stageId: null, projectPosition: 0 }).where(open);
      const stop = choice === "delete";
      if (activeSeries.length) await tx.update(taskSeries).set(stop ? { stoppedAt: at }
        : { projectId: null, stageId: null }).where(activeSeriesFilter);
      const [undo] = await tx.update(projects).set({
        ...(deleting ? { deletedAt: at } : { status: "done" as const, completedAt: at, statusChangedAt: at }),
        undo: { status: row.status, completedAt: row.completedAt?.toISOString() ?? null,
          statusChangedAt: row.statusChangedAt.toISOString(), tasks: affected,
          series: activeSeries.map(series => ({ id: series.id, stageId: series.stageId, stopped: stop })) },
      }).where(eq(projects.id, row.id)).returning({ id: projects.id, version });
      return { undo };
    });
  }

  function editStages<T>(id: string, edit: (tx: Tx, rows: Stage[], projectId: string, course: boolean) => Promise<T>) {
    return change(async (tx, userId) => {
      const row = await lock(tx, userId, id);
      const result = await edit(tx, await stageList(tx, row.id), row.id, row.course);
      await tx.update(projects).set({ undo: null }).where(eq(projects.id, row.id));
      return result;
    });
  }

  return {
    addProject(form: FormData) {
      return change(async (tx, userId) => {
        const values = fields(form);
        await checkCategory(tx, userId, values.categoryId);
        const [last] = await tx.select({ position: max(projects.position) }).from(projects).where(eq(projects.userId, userId));
        const at = now();
        const course = form.get("course") === "true";
        const [project] = await tx.insert(projects).values({ ...values, course, userId, position: (last.position ?? -1) + 1,
          createdAt: at, statusChangedAt: at }).returning(projectColumns);
        if (form.has("lessons")) {
          const raw = form.get("lessons");
          if (!course || typeof raw !== "string" || raw.length > 900000) throw new ValidationError("dataInvalid");
          let lessons: unknown;
          try { lessons = JSON.parse(raw); } catch { throw new ValidationError("dataInvalid"); }
          if (!validLessons(lessons)) throw new ValidationError("dataInvalid");
          const chapters = new Map([...new Set(lessons.map(row => row.chapter).filter(Boolean))]
            .map(title => [title, crypto.randomUUID()]));
          if (chapters.size) await tx.insert(stages).values([...chapters].map(([title, id], position) =>
            ({ id, projectId: project.id, position, name: name(title) })));
          await tx.insert(tasks).values(lessons.map((lesson, projectPosition) => ({
            userId, projectId: project.id, projectPosition, categoryId: values.categoryId,
            stageId: chapters.get(lesson.chapter), title: parseTitle(lesson.title),
            notes: lesson.youtubeId ? "https://www.youtube.com/watch?v=" + lesson.youtubeId : "",
            videoSeconds: lesson.seconds,
          })));
        }
        return { project };
      });
    },
    updateProject(id: string, form: FormData) {
      return change(async (tx, userId) => {
        const values = fields(form);
        await checkCategory(tx, userId, values.categoryId);
        const row = await lock(tx, userId, id);
        await tx.update(projects).set({ ...values, categoryUndoId: null, undo: null }).where(eq(projects.id, row.id));
        return undefined;
      });
    },
    /** Position counts within the list the user sees: same kind and same status. */
    moveProject(id: string, position: number) {
      return change(async (tx, userId) => {
        const row = await lock(tx, userId, id);
        const group = await tx.select({ id: projects.id, position: projects.position }).from(projects)
          .where(and(activeRows(userId), eq(projects.course, row.course), eq(projects.status, row.status)))
          .orderBy(...projectOrder).for("update");
        if (!Number.isInteger(position) || position < 0 || position >= group.length) throw new ValidationError("dataInvalid");
        const order = group.filter(item => item.id !== row.id);
        order.splice(position, 0, row);
        // Reuse the positions this list already holds, so the other lists stay untouched.
        let slot = -1;
        for (const [index, item] of order.entries()) {
          slot = Math.max(slot + 1, group[index].position);
          if (item.position !== slot) await tx.update(projects).set({ position: slot }).where(eq(projects.id, item.id));
        }
        return undefined;
      });
    },
    pauseProject(id: string) { return status(id, "paused"); },
    reopenProject(id: string) { return status(id, "active"); },
    finishProject(id: string, choice?: OpenTaskChoice) { return close(id, false, choice); },
    deleteProject(id: string, choice?: OpenTaskChoice) { return close(id, true, choice); },
    async restoreProject(undo: ProjectUndo) {
      let owner = "";
      const ids: string[] = [];
      const result = await change(async (tx, userId) => {
        owner = userId;
        const row = await lock(tx, userId, undo?.id, true);
        const saved = row.undo;
        if (!saved || row.version !== undo.version) throw new ValidationError("undoStale");
        await tx.update(projects).set({ status: saved.status, deletedAt: null, undo: null,
          completedAt: saved.completedAt ? new Date(saved.completedAt) : null,
          statusChangedAt: new Date(saved.statusChangedAt) }).where(eq(projects.id, row.id));
        // Project and affected series/tasks share the closing transaction's xmin.
        for (const series of saved.series ?? []) {
          await tx.update(taskSeries).set(series.stopped ? { stoppedAt: null }
            : { projectId: row.id, stageId: series.stageId }).where(and(eq(taskSeries.userId, userId),
            eq(taskSeries.id, series.id), eq(version, row.version)));
        }
        for (const task of saved.tasks) {
          const [restored] = await tx.update(tasks).set({ projectId: row.id, stageId: task.stageId,
            projectPosition: task.projectPosition, deletedAt: null }).where(and(eq(tasks.userId, userId),
            eq(tasks.id, task.id), eq(version, row.version),
            or(isNull(tasks.deletedAt), gt(tasks.deletedAt, PURGING_TASK_SENTINEL)))).returning({ id: tasks.id });
          if (restored) ids.push(task.id);
        }
        return { skipped: saved.tasks.length - ids.length };
      });
      if (result.ok && ids.length && (await scheduleUser(owner, now(), { kind: "tasks", ids })).reminderWarning) {
        result.reminderWarning = true;
      }
      return result;
    },
    addStage(id: string, title: string) {
      return editStages(id, async (tx, rows, projectId, course) => {
        if (rows.length >= (course ? 100 : 20)) throw new ValidationError("stageLimit");
        const [stage] = await tx.insert(stages).values({ projectId, name: name(title),
          position: (rows.at(-1)?.position ?? -1) + 1 }).returning();
        return { stage };
      });
    },
    renameStage(id: string, stageId: string, title: string) {
      return editStages(id, async (tx, rows) => {
        await tx.update(stages).set({ name: name(title) }).where(eq(stages.id, findStage(rows, stageId).id));
        return undefined;
      });
    },
    moveStage(id: string, stageId: string, direction: "up" | "down") {
      return editStages(id, async (tx, rows) => {
        if (direction !== "up" && direction !== "down") throw new ValidationError("directionInvalid");
        const row = findStage(rows, stageId);
        const other = rows[rows.indexOf(row) + (direction === "up" ? -1 : 1)];
        if (other) {
          await tx.update(stages).set({ position: other.position }).where(eq(stages.id, row.id));
          await tx.update(stages).set({ position: row.position }).where(eq(stages.id, other.id));
        }
        return undefined;
      });
    },
    deleteStage(id: string, stageId: string) {
      return editStages(id, async (tx, rows) => {
        await tx.delete(stages).where(eq(stages.id, findStage(rows, stageId).id));
        return undefined;
      });
    },
    moveProjectTask(id: string, taskId: string, stageId: string | null, position: number) {
      return change(async (tx, userId) => {
        const project = await lock(tx, userId, id);
        const target = stageId === null ? null : findStage(await stageList(tx, project.id), stageId).id;
        const rows = await tx.select({ id: tasks.id, stageId: tasks.stageId, position: tasks.projectPosition,
          seriesId: tasks.seriesId, seriesDate: tasks.seriesDate, plannedDate: tasks.plannedDate,
          dueDate: tasks.dueDate, startTime: tasks.startTime, completedAt: tasks.completedAt })
          .from(tasks).where(and(eq(tasks.projectId, project.id), isNull(tasks.deletedAt)))
          .orderBy(tasks.projectPosition, tasks.createdAt, tasks.id).for("update");
        const key = parseTaskId(taskId).toLowerCase();
        const row = rows.find(item => item.id === key);
        const group = rows.filter(item => item.stageId === target && item.id !== key);
        const visible = collapseSeriesTasks(group, localDate(now()));
        if (!row || !Number.isInteger(position) || position < 0 || position > visible.length) throw new ValidationError("dataInvalid");
        group.splice(position === visible.length ? group.length : group.indexOf(visible[position]), 0, row);
        // Save a long playlist in one round trip, including moves into another stage.
        const changes = group.flatMap((task, index) => task.stageId === target && task.position === index
          ? [] : [sql`(${task.id}::uuid, ${index}::int)`]);
        if (changes.length) await tx.execute(sql`
          update tasks set stage_id = ${target}::uuid, project_position = moved.pos
          from (values ${sql.join(changes, sql`, `)}) as moved(id, pos)
          where tasks.id = moved.id and tasks.project_id = ${project.id} and tasks.user_id = ${userId}
        `);
        return undefined;
      });
    },
  };
}
