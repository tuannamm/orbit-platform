import type { JSONContent } from "@tiptap/core";
import type { ColorKey } from "../lib/category-colors.ts";
import { sql } from "drizzle-orm";
import { foreignKey, jsonb, numeric, bigint, boolean, check, date, index, integer, pgTable, primaryKey, smallint, text, time, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// user, session, account, verification and rateLimit follow the shape Better Auth requires.
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt,
  updatedAt,
});

const userId = () => text("user_id").notNull().references(() => user.id, { onDelete: "cascade" });

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: userId(),
  createdAt,
  updatedAt,
}, (t) => [index("session_user_id_idx").on(t.userId)]);

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: userId(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt,
  updatedAt,
}, (t) => [index("account_user_id_idx").on(t.userId)]);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt,
  updatedAt,
}, (t) => [index("verification_identifier_idx").on(t.identifier)]);

export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const categories = pgTable("categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  name: text("name").notNull(),
  color: text("color").$type<ColorKey>().notNull(),
  position: integer("position").notNull(),
  createdAt,
}, t => [
  uniqueIndex("categories_user_name_idx").on(t.userId, sql`lower(${t.name})`),
  check("categories_name_length", sql`char_length(btrim("name")) >= 1 and char_length("name") <= 40`),
  check("categories_color", sql`"color" in ('teal','blue','violet','pink','red','orange','yellow','slate')`),
]);

const categoryId = () => uuid("category_id").references(() => categories.id, { onDelete: "set null" });

export const projects = pgTable("projects", {
  course: boolean("course").notNull().default(false),
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  name: text("name").notNull(),
  goal: text("goal").notNull().default(""),
  categoryId: categoryId(),
  categoryUndoId: uuid("category_undo_id"),
  dueDate: date("due_date"),
  status: text("status").$type<"active" | "paused" | "done">().notNull().default("active"),
  position: integer("position").notNull(),
  createdAt,
  statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  undo: jsonb("undo").$type<{
    status: "active" | "paused" | "done"; statusChangedAt: string; completedAt: string | null;
    tasks: { id: string; stageId: string | null; projectPosition: number }[];
    series?: { id: string; stageId: string | null; stopped: boolean }[];
  }>(),
}, t => [
  uniqueIndex("projects_owner_idx").on(t.userId, t.id),
  index("projects_list_idx").on(t.userId, t.status, t.position),
  check("projects_name_length", sql`char_length(btrim("name")) >= 1 and char_length("name") <= 80`),
  check("projects_goal_length", sql`char_length("goal") <= 300`),
  check("projects_status", sql`"status" in ('active','paused','done') and ("status" = 'done') = ("completed_at" is not null)`),
  check("projects_position", sql`"position" >= 0`),
]);

export const projectStages = pgTable("project_stages", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  position: integer("position").notNull(),
}, t => [
  uniqueIndex("stages_project_idx").on(t.projectId, t.id),
  check("stages_name_length", sql`char_length(btrim("name")) >= 1 and char_length("name") <= 80`),
  check("stages_position", sql`"position" >= 0`),
]);

export const taskSeries = pgTable("task_series", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  startDate: date("start_date").notNull(),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  categoryId: categoryId(),
  categoryUndoId: uuid("category_undo_id"),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  stageId: uuid("stage_id").references(() => projectStages.id, { onDelete: "set null" }),
  stageProjectId: uuid("stage_project_id").generatedAlwaysAs(sql`case when stage_id is not null then project_id end`),
  startTime: time("start_time"),
  durationMinutes: integer("duration_minutes"),
  travelMinutes: integer("travel_minutes").notNull().default(0),
  remindMinutes: integer("remind_minutes").default(15),
  important: boolean("important"),
  urgent: boolean("urgent"),
  checklist: jsonb("checklist").$type<{ id: string; text: string; done: boolean }[]>().notNull().default(sql`'[]'::jsonb`),
  createdUntil: date("created_until").notNull(),
  stoppedAt: timestamp("stopped_at", { withTimezone: true }),
  createdAt,
  undo: jsonb("undo").$type<{ taskId: string; taskSeriesDate: string; deletedIds: string[] }>(),
}, (t) => [
  uniqueIndex("task_series_owner_idx").on(t.userId, t.id),
  index("task_series_user_idx").on(t.userId),
  foreignKey({ columns: [t.userId, t.projectId], foreignColumns: [projects.userId, projects.id] }),
  foreignKey({ columns: [t.stageProjectId, t.stageId], foreignColumns: [projectStages.projectId, projectStages.id] }),
  check("task_series_title_length", sql`char_length(btrim("title")) >= 1 and char_length("title") <= 500`),
  check("task_series_notes_length", sql`char_length("notes") <= 10000`),
  check("task_series_timed_requires_duration", sql`"start_time" is null or "duration_minutes" is not null`),
  check("task_series_duration_range", sql`"duration_minutes" is null or ("duration_minutes" >= 1 and "duration_minutes" <= 1440)`),
  check("task_series_duration_step", sql`"duration_minutes" is null or "duration_minutes" % 15 = 0`),
  check("task_series_travel_range", sql`"travel_minutes" >= 0 and "travel_minutes" <= 720`),
  check("task_series_remind_range", sql`"remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440)`),
  check("task_series_created_until", sql`"created_until" >= "start_date"`),
  check("task_series_checklist_array", sql`jsonb_typeof("checklist") = 'array' and jsonb_array_length("checklist") <= 50`),
]);

export type TaskSeries = Omit<typeof taskSeries.$inferSelect, "stageProjectId">;

export type TaskVideo = { id: string; title: string; seconds: number; done: boolean };
export const tasks = pgTable("tasks", {
  videos: jsonb("videos").$type<TaskVideo[]>().notNull().default(sql`'[]'::jsonb`),
  videoSeconds: integer("video_seconds"),
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  categoryId: categoryId(),
  categoryUndoId: uuid("category_undo_id"),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  stageId: uuid("stage_id").references(() => projectStages.id, { onDelete: "set null" }),
  // MATCH FULL in 0006 rejects a stage without a project after both SET NULL cascades run.
  stageProjectId: uuid("stage_project_id").generatedAlwaysAs(sql`case when stage_id is not null then project_id end`),
  projectPosition: integer("project_position").notNull().default(0),
  seriesId: uuid("series_id").references(() => taskSeries.id, { onDelete: "set null" }),
  seriesDate: date("series_date"),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  plannedDate: date("planned_date"),
  dueDate: date("due_date"),
  startTime: time("start_time"),
  important: boolean("important"),
  urgent: boolean("urgent"),
  durationMinutes: integer("duration_minutes"),
  travelMinutes: integer("travel_minutes").notNull().default(0),
  remindMinutes: integer("remind_minutes").default(15),
  checklist: jsonb("checklist").$type<{ id: string; text: string; done: boolean }[]>().notNull().default(sql`'[]'::jsonb`),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt,
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [
  foreignKey({ columns: [t.userId, t.projectId], foreignColumns: [projects.userId, projects.id] }),
  foreignKey({ columns: [t.stageProjectId, t.stageId], foreignColumns: [projectStages.projectId, projectStages.id] }),
  foreignKey({ columns: [t.userId, t.seriesId], foreignColumns: [taskSeries.userId, taskSeries.id] }),
  uniqueIndex("tasks_owner_idx").on(t.userId, t.id),
  uniqueIndex("tasks_series_date_idx").on(t.seriesId, t.seriesDate),
  index("tasks_project_idx").on(t.projectId, t.stageId, t.projectPosition),
  check("tasks_project_position", sql`"project_position" >= 0`),
  index("tasks_user_id_idx").on(t.userId),
  check("tasks_timed_requires_date_duration", sql`"start_time" is null or ("planned_date" is not null and "duration_minutes" is not null)`),
  check("tasks_duration_range", sql`"duration_minutes" is null or ("duration_minutes" >= 1 and "duration_minutes" <= 1440)`),
  check("tasks_video_range", sql`"video_seconds" is null or "video_seconds" between 1 and 86400`),
  check("tasks_duration_step", sql`"duration_minutes" is null or "duration_minutes" % 15 = 0 or ("start_time" is not null and "video_seconds" is not null and "duration_minutes" = ("video_seconds" + 59) / 60)`),
  check("tasks_travel_range", sql`"travel_minutes" >= 0 and "travel_minutes" <= 720`),
  check("tasks_remind_range", sql`"remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440)`),
  check("tasks_series_requires_date", sql`"series_id" is null or "series_date" is not null`),
  check("tasks_checklist_array", sql`jsonb_typeof("checklist") = 'array' and jsonb_array_length("checklist") <= 50`),
]);

export type Task = Omit<typeof tasks.$inferSelect, "stageProjectId" | "videoSeconds" | "videos"> & { videos?: TaskVideo[]; videoSeconds?: number | null; projectName?: string | null; repeatsWeekly?: boolean; fileCount?: number };

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  categoryId: categoryId(),
  categoryUndoId: uuid("category_undo_id"),
  title: text("title").notNull(),
  location: text("location").notNull().default(""),
  date: date("date").notNull(),
  startTime: time("start_time").notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(60),
  travelMinutes: integer("travel_minutes").notNull().default(0),
  remindMinutes: integer("remind_minutes").default(15),
  repeatsWeekly: boolean("repeats_weekly").notNull().default(false),
  repeatUntil: date("repeat_until"),
  createdAt,
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [
  index("events_user_date_idx").on(t.userId, t.date),
  check("events_title_length", sql`char_length(btrim("title")) >= 1 and char_length("title") <= 500`),
  check("events_location_length", sql`char_length("location") <= 500`),
  check("events_duration_range", sql`"duration_minutes" >= 1 and "duration_minutes" <= 1440`),
  check("events_travel_range", sql`"travel_minutes" >= 0 and "travel_minutes" <= 720`),
  check("events_remind_range", sql`"remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440)`),
  check("events_repeat_until_valid", sql`"repeat_until" is null or ("repeats_weekly" and "repeat_until" >= "date")`),
]);

export type EventRow = typeof events.$inferSelect;

export const eventCancellations = pgTable("event_cancellations", {
  eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
}, (t) => [
  primaryKey({ columns: [t.eventId, t.date] }),
]);

export const eventCompletions = pgTable("event_completions", {
  eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
}, t => [primaryKey({ columns: [t.eventId, t.date] })]);

export type EventCancellation = typeof eventCancellations.$inferSelect;

export const pushSubscriptions = pgTable("push_subscriptions", {
  userId: userId(),
  endpoint: text("endpoint").primaryKey(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt,
});

export const probes = pgTable("reminder_probes", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  runId: uuid("run_id").notNull(),
  // Only the initiating device can supply evidence for this run.
  endpoint: text("endpoint").notNull(),
  token: uuid("token").notNull().defaultRandom(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  pushedAt: timestamp("pushed_at", { withTimezone: true }),
  displayedAt: timestamp("displayed_at", { withTimezone: true }),
  error: text("error"),
}, t => [index("probe_user_time_idx").on(t.userId, t.scheduledAt)]);

export const userSettings = pgTable("user_settings", {
  userId: userId().primaryKey(),
  locale: text("locale").$type<"en" | "vi">().notNull().default("en"),
  enabled: boolean("reminders_enabled").notNull().default(true),
  openClaimAt: timestamp("open_claim_at", { withTimezone: true }),
  lastOpenPlanAt: timestamp("last_open_plan_at", { withTimezone: true }),
  reviewTime: time("review_time").notNull().default("22:30"),
}, t => [check("user_settings_locale", sql`${t.locale} in ('en', 'vi')`)]);

export const sentReminders = pgTable("sent_reminders", {
  userId: userId(),
  key: text("key").notNull(),
  endpoint: text("endpoint").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.userId, t.key, t.endpoint] })]);

export const taskFiles = pgTable("task_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  taskId: uuid("task_id").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  size: integer("size").notNull(),
  width: integer("width"),
  height: integer("height"),
  status: text("status").$type<"pending" | "ready" | "deleting">().notNull().default("pending"),
  position: integer("position").notNull(),
  createdAt,
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, t => [
  // Composite FK ensures PostgreSQL refuses attaching a file to another user's task.
  foreignKey({ columns: [t.userId, t.taskId], foreignColumns: [tasks.userId, tasks.id] }).onDelete("cascade"),
  index("task_files_task_idx").on(t.userId, t.taskId, t.position),
  index("task_files_cleanup_idx").on(t.status, t.createdAt, t.deletedAt),
  check("task_files_name_length", sql`char_length(btrim("name")) >= 1 and char_length("name") <= 200`),
  check("task_files_type", sql`"type" in ('image/jpeg','image/png','image/webp','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')`),
  check("task_files_size_range", sql`"size" >= 1 and "size" <= 20971520`),
  check("task_files_dimensions", sql`("width" is null and "height" is null) or ("width" >= 1 and "width" <= 2000 and "height" >= 1 and "height" <= 2000)`),
  check("task_files_status", sql`"status" in ('pending','ready','deleting')`),
  check("task_files_position", sql`"position" >= 0`),
]);

export type TaskFile = typeof taskFiles.$inferSelect;

export const habitGroups = pgTable("habit_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  createdAt,
  updatedAt,
}, t => [
  uniqueIndex("habit_groups_owner_idx").on(t.userId, t.id),
  check("habit_group_name", sql`char_length(btrim("name")) between 1 and 80`),
]);

const habitGoal = () => ({
  direction: text("direction", { enum: ["build", "limit"] }).notNull(),
  measure: text("measure", { enum: ["check", "quantity", "duration"] }).notNull(),
  period: text("period", { enum: ["day", "week", "month"] }).notNull(),
  target: numeric("target", { precision: 14, scale: 3 }).notNull(),
  unit: text("unit"),
  startDate: date("start_date").notNull(),
  frequency: text("frequency", { enum: ["daily", "weekdays", "monthdays", "interval"] }).notNull().default("daily"),
  days: integer("days").array().notNull().default(sql`'{}'::integer[]`),
  intervalDays: integer("interval_days").notNull().default(1),
});

export const habits = pgTable("habits", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: userId(),
  name: text("name").notNull(),
  groupId: uuid("group_id"),
  categoryId: categoryId(),
  categoryUndoId: uuid("category_undo_id"),
  position: integer("position").notNull().default(0),
  ...habitGoal(),
  binaryLimit: boolean("binary_limit").notNull().default(false),
  step: numeric("step", { precision: 14, scale: 3 }).notNull().default("1"),
  icon: text("icon").notNull().default("circle-check"),
  color: text("color").$type<ColorKey>().notNull().default("violet"),
  notes: text("notes").notNull().default(""),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt,
  updatedAt,
}, t => [
  foreignKey({ columns: [t.userId, t.groupId], foreignColumns: [habitGroups.userId, habitGroups.id] }),
  index("habits_owner_idx").on(t.userId, t.groupId, t.position),
  check("habit_name", sql`char_length(btrim("name")) between 1 and 120`),
  check("habit_target", sql`"target" <> 'NaN' and (("direction" = 'build' and "target" > 0) or ("direction" = 'limit' and "target" >= 0))`),
  check("habit_measure", sql`"measure" in ('check','quantity','duration')`),
  check("habit_step", sql`"step" > 0 and "step" <> 'NaN'`),
  check("habit_frequency", sql`"frequency" in ('daily','weekdays','monthdays','interval') and "interval_days" between 1 and 365`),
  check("habit_color", sql`"color" in ('teal','blue','violet','pink','red','orange','yellow','slate')`),
  check("habit_period", sql`"period" in ('day','week','month')`),
]);

export const habitEntries = pgTable("habit_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  habitId: uuid("habit_id").notNull().references(() => habits.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  amount: numeric("amount", { precision: 14, scale: 3 }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  note: text("note"),
  createdAt,
  updatedAt,
}, t => [
  index("habit_entries_day_idx").on(t.habitId, t.date),
  check("habit_entry_amount", sql`"amount" >= 0 and "amount" <> 'NaN'`),
]);


export const habitGoalHistory = pgTable("habit_goal_history", {
  id: uuid("id").defaultRandom().primaryKey(),
  habitId: uuid("habit_id").notNull().references(() => habits.id, { onDelete: "cascade" }),
  ...habitGoal(),
  replacedAt: timestamp("replaced_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("habit_goal_replaced_idx").on(t.habitId, t.replacedAt)]);

export const habitReviews = pgTable("habit_reviews", {
  userId: userId(),
  date: date("date").notNull(),
  habitIds: uuid("habit_ids").array().notNull(),
  zeroIds: uuid("zero_ids").array().notNull(),
  note: text("note").notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.userId, t.date] })]);

export const habitSamples = pgTable("habit_samples", {
  userId: userId().primaryKey(),
  habitIds: uuid("habit_ids").array().notNull(),
  groupIds: uuid("group_ids").array().notNull(),
});

export const habitReflections = pgTable("habit_reflections", {
  userId: userId(),
  period: text("period", { enum: ["week", "month"] }).notNull(),
  start: date("start").notNull(),
  note: text("note").notNull(),
  revision: uuid("revision").defaultRandom().notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.period, t.start] }),
  check("habit_reflection_period", sql`"period" in ('week', 'month')`),
]);

export const journalEntries = pgTable("journal_entries", {
  userId: userId(),
  day: date("day").notNull(),
  body: text("body").notNull().default(""),
  revision: integer("revision").notNull().default(0),
  mood: integer("mood"),
  sample: boolean("sample").notNull().default(false),
  favorite: boolean("favorite").notNull().default(false),
  photos: jsonb("photos").$type<string[]>().notNull().default([]),
}, t => [primaryKey({ columns: [t.userId, t.day] })]);

// Captured by the planned_date trigger in migration 0022 for all scheduling paths.
export const taskMoves = pgTable("task_moves", {
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date").notNull(),
  movedOn: date("moved_on").notNull(),
}, t => [
  primaryKey({ columns: [t.taskId, t.fromDate, t.toDate] }),
  index("task_moves_to_idx").on(t.toDate),
]);

export const noteFolders = pgTable("note_folders", {
  position: integer("position"),
  sample: boolean("sample").notNull().default(false),
  userId: userId(),
  id: uuid("id").defaultRandom().notNull(),
  parentId: uuid("parent_id"),
  name: text("name").notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.id] }),
  foreignKey({ columns: [t.userId, t.parentId], foreignColumns: [t.userId, t.id] }),
  uniqueIndex("note_folders_name_idx").on(t.userId, sql`coalesce("parent_id"::text, '')`, sql`lower("name")`),
  check("note_folder_name", sql`char_length(btrim("name")) between 1 and 60`),
  check("note_folder_parent", sql`"parent_id" <> "id"`),
]);

export const noteTags = pgTable("note_tags", {
  sample: boolean("sample").notNull().default(false),
  userId: userId(),
  id: uuid("id").defaultRandom().notNull(),
  name: text("name").notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.id] }),
  uniqueIndex("note_tags_name_idx").on(t.userId, sql`lower("name")`),
  check("note_tag_name", sql`char_length(btrim("name")) between 1 and 60`),
]);

export const notes = pgTable("notes", {
  position: integer("position"),
  sample: boolean("sample").notNull().default(false),
  document: jsonb("document").$type<JSONContent>(),
  userId: userId(),
  id: uuid("id").defaultRandom().notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  folderId: uuid("folder_id"),
  revision: integer("revision").notNull().default(1),
  createdAt,
  updatedAt,
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, t => [
  primaryKey({ columns: [t.userId, t.id] }),
  foreignKey({ columns: [t.userId, t.folderId], foreignColumns: [noteFolders.userId, noteFolders.id] }),
  index("notes_active_idx").on(t.userId, t.updatedAt).where(sql`"deleted_at" is null`),
  check("note_content", sql`char_length("title") <= 200 and char_length("body") <= 100000 and ("title" <> '' or "body" <> '')`),
]);

export const noteTagLinks = pgTable("note_tag_links", {
  userId: userId(),
  noteId: uuid("note_id").notNull(),
  tagId: uuid("tag_id").notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.noteId, t.tagId] }),
  foreignKey({ columns: [t.userId, t.noteId], foreignColumns: [notes.userId, notes.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.userId, t.tagId], foreignColumns: [noteTags.userId, noteTags.id] }).onDelete("cascade"),
  index("note_tag_links_tag_idx").on(t.userId, t.tagId),
]);

export const noteFiles = pgTable("note_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  createdAt,
}, t => [
  index("note_files_user_idx").on(t.userId),
]);

export const lingoWords = pgTable("lingo_words", {
  userId: userId(),
  id: uuid("id").notNull().defaultRandom(),
  exam: text("exam").$type<"ielts" | "hsk">().notNull(),
  term: text("term").notNull(),
  reading: text("reading").notNull().default(""),
  meaning: text("meaning").notNull(),
  partOfSpeech: text("part_of_speech").notNull().default(""),
  topic: text("topic").notNull().default(""),
  level: smallint("level"),
  skills: text("skills").array().$type<("writing" | "speaking" | "reading" | "listening")[]>().notNull().default([]),
  collocations: text("collocations").notNull().default(""),
  synonyms: text("synonyms").notNull().default(""),
  wordFamily: text("word_family").notNull().default(""),
  measureWord: text("measure_word").notNull().default(""),
  example: text("example").notNull().default(""),
  exampleReading: text("example_reading").notNull().default(""),
  exampleTranslation: text("example_translation").notNull().default(""),
  imageUrl: text("image_url").notNull().default(""),
  box: smallint("box").notNull().default(0),
  dueOn: date("due_on").notNull(),
  createdAt,
  updatedAt,
}, t => [
  primaryKey({ columns: [t.userId, t.id] }),
  index("lingo_words_user_exam_due_idx").on(t.userId, t.exam, t.dueOn),
  check("lingo_words_exam_check", sql`${t.exam} in ('ielts', 'hsk')`),
  check("lingo_words_level_check", sql`${t.level} is null or ${t.level} between 1 and 7`),
  check("lingo_words_box_check", sql`${t.box} between 0 and 6`),
  check("lingo_words_term_check", sql`length(trim(${t.term})) > 0`),
  check("lingo_words_meaning_check", sql`length(trim(${t.meaning})) > 0`),
]);

export const lingoEntries = pgTable("lingo_entries", {
  userId: userId(), id: uuid("id").notNull().defaultRandom(),
  exam: text("exam").$type<"ielts" | "hsk">().notNull(),
  kind: text("kind").$type<"grammar" | "pattern" | "mistake" | "idea">().notNull(),
  title: text("title").notNull(), body: text("body").notNull(), document: jsonb("document").$type<JSONContent>().notNull(),
  topic: text("topic").notNull().default(""), level: smallint("level"),
  revision: integer("revision").notNull().default(1), createdAt, updatedAt,
}, t => [
  primaryKey({ columns: [t.userId, t.id] }),
  index("lingo_entries_user_exam_updated_idx").on(t.userId, t.exam, t.updatedAt),
  check("lingo_entries_exam_check", sql`${t.exam} in ('ielts', 'hsk')`),
  check("lingo_entries_kind_check", sql`${t.kind} in ('grammar', 'pattern', 'mistake', 'idea') and (${t.exam} = 'ielts' or ${t.kind} <> 'idea')`),
  check("lingo_entries_title_check", sql`length(trim(${t.title})) between 1 and 200`),
  check("lingo_entries_body_check", sql`length(${t.body}) <= 100000`),
  check("lingo_entries_level_check", sql`${t.level} is null or ${t.level} between 1 and 7`),
]);

export const lingoEntryWords = pgTable("lingo_entry_words", {
  userId: text("user_id").notNull(), entryId: uuid("entry_id").notNull(), wordId: uuid("word_id").notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.entryId, t.wordId] }),
  foreignKey({ columns: [t.userId, t.entryId], foreignColumns: [lingoEntries.userId, lingoEntries.id] }).onDelete("cascade"),
  foreignKey({ columns: [t.userId, t.wordId], foreignColumns: [lingoWords.userId, lingoWords.id] }).onDelete("cascade"),
  index("lingo_entry_words_user_word_idx").on(t.userId, t.wordId),
]);
