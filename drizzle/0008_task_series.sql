CREATE TABLE "task_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"start_date" date NOT NULL,
	"title" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"category_id" uuid,
	"category_undo_id" uuid,
	"project_id" uuid,
	"stage_id" uuid,
	"stage_project_id" uuid GENERATED ALWAYS AS (case when stage_id is not null then project_id end) STORED,
	"start_time" time,
	"duration_minutes" integer,
	"travel_minutes" integer DEFAULT 0 NOT NULL,
	"remind_minutes" integer DEFAULT 15,
	"important" boolean,
	"urgent" boolean,
	"created_until" date NOT NULL,
	"stopped_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undo" jsonb,
	CONSTRAINT "task_series_title_length" CHECK (char_length(btrim("title")) >= 1 and char_length("title") <= 500),
	CONSTRAINT "task_series_notes_length" CHECK (char_length("notes") <= 10000),
	CONSTRAINT "task_series_timed_requires_duration" CHECK ("start_time" is null or "duration_minutes" is not null),
	CONSTRAINT "task_series_duration_range" CHECK ("duration_minutes" is null or ("duration_minutes" >= 1 and "duration_minutes" <= 1440)),
	CONSTRAINT "task_series_travel_range" CHECK ("travel_minutes" >= 0 and "travel_minutes" <= 720),
	CONSTRAINT "task_series_remind_range" CHECK ("remind_minutes" is null or ("remind_minutes" >= 0 and "remind_minutes" <= 1440)),
	CONSTRAINT "task_series_created_until" CHECK ("created_until" >= "start_date")
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "series_date" date;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_stage_id_project_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."project_stages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_user_id_project_id_projects_user_id_id_fk" FOREIGN KEY ("user_id","project_id") REFERENCES "public"."projects"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_stage_project_id_stage_id_project_stages_project_id_id_fk" FOREIGN KEY ("stage_project_id","stage_id") REFERENCES "public"."project_stages"("project_id","id") MATCH FULL ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_series_owner_idx" ON "task_series" USING btree ("user_id","id");--> statement-breakpoint
CREATE INDEX "task_series_user_idx" ON "task_series" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_series_id_task_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."task_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_series_id_task_series_user_id_id_fk" FOREIGN KEY ("user_id","series_id") REFERENCES "public"."task_series"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_series_date_idx" ON "tasks" USING btree ("series_id","series_date");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_series_requires_date" CHECK ("series_id" is null or "series_date" is not null);