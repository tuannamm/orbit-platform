import type { ColorKey } from "../lib/category-colors.ts";
import { sql } from "drizzle-orm";
import { bigint, boolean, check, date, index, integer, pgTable, primaryKey, text, time, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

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

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: userId(),
  categoryId: categoryId(),
  categoryUndoId: uuid("category_undo_id"),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  plannedDate: date("planned_date"),
  dueDate: date("due_date"),
  startTime: time("start_time"),
  durationMinutes: integer("duration_minutes"),
  travelMinutes: integer("travel_minutes").notNull().default(0),
  remindMinutes: integer("remind_minutes").default(15),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt,
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
}, (t) => [
  index("tasks_user_id_idx").on(t.userId),
  check("tasks_timed_requires_date_duration", sql`"start_time" is null or ("planned_date" is not null and "duration_minutes" is not null)`),
  check("tasks_duration_range", sql`"duration_minutes" is null or ("duration_minutes" >= 1 and "duration_minutes" <= 1440)`),
  check("tasks_travel_range", sql`"travel_minutes" >= 0 and "travel_minutes" <= 720`),
  check("tasks_remind_range", sql`"remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440)`),
]);

export type Task = typeof tasks.$inferSelect;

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
