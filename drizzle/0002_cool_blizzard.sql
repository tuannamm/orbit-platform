CREATE TABLE "event_cancellations" (
	"event_id" uuid NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "event_cancellations_event_id_date_pk" PRIMARY KEY("event_id","date")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"date" date NOT NULL,
	"start_time" time NOT NULL,
	"duration_minutes" integer DEFAULT 60 NOT NULL,
	"travel_minutes" integer DEFAULT 0 NOT NULL,
	"remind_minutes" integer DEFAULT 15,
	"repeats_weekly" boolean DEFAULT false NOT NULL,
	"repeat_until" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "events_title_length" CHECK (char_length(btrim("title")) >= 1 and char_length("title") <= 500),
	CONSTRAINT "events_location_length" CHECK (char_length("location") <= 500),
	CONSTRAINT "events_duration_range" CHECK ("duration_minutes" >= 1 and "duration_minutes" <= 1440),
	CONSTRAINT "events_travel_range" CHECK ("travel_minutes" >= 0 and "travel_minutes" <= 720),
	CONSTRAINT "events_remind_range" CHECK ("remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440)),
	CONSTRAINT "events_repeat_until_valid" CHECK ("repeat_until" is null or ("repeats_weekly" and "repeat_until" >= "date"))
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "start_time" time;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "travel_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "remind_minutes" integer DEFAULT 15;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_cancellations" ADD CONSTRAINT "event_cancellations_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_user_date_idx" ON "events" USING btree ("user_id","date");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_timed_requires_date_duration" CHECK ("start_time" is null or ("planned_date" is not null and "duration_minutes" is not null));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_duration_range" CHECK ("duration_minutes" is null or ("duration_minutes" >= 1 and "duration_minutes" <= 1440));--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_travel_range" CHECK ("travel_minutes" >= 0 and "travel_minutes" <= 720);--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_remind_range" CHECK ("remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440));