CREATE TABLE "project_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "stages_name_length" CHECK (char_length(btrim("name")) >= 1 and char_length("name") <= 80),
	CONSTRAINT "stages_position" CHECK ("position" >= 0)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"goal" text DEFAULT '' NOT NULL,
	"category_id" uuid,
	"category_undo_id" uuid,
	"due_date" date,
	"status" text DEFAULT 'active' NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"undo" jsonb,
	CONSTRAINT "projects_name_length" CHECK (char_length(btrim("name")) >= 1 and char_length("name") <= 80),
	CONSTRAINT "projects_goal_length" CHECK (char_length("goal") <= 300),
	CONSTRAINT "projects_status" CHECK ("status" in ('active','paused','done') and ("status" = 'done') = ("completed_at" is not null)),
	CONSTRAINT "projects_position" CHECK ("position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "stage_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "stage_project_id" uuid GENERATED ALWAYS AS (case when stage_id is not null then project_id end) STORED;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "project_position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "project_stages" ADD CONSTRAINT "project_stages_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stages_project_idx" ON "project_stages" USING btree ("project_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "projects_owner_idx" ON "projects" USING btree ("user_id","id");--> statement-breakpoint
CREATE INDEX "projects_list_idx" ON "projects" USING btree ("user_id","status","position");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_stage_id_project_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."project_stages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_project_id_projects_user_id_id_fk" FOREIGN KEY ("user_id","project_id") REFERENCES "public"."projects"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_stage_project_id_stage_id_project_stages_project_id_id_fk" FOREIGN KEY ("stage_project_id","stage_id") REFERENCES "public"."project_stages"("project_id","id") MATCH FULL ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_project_idx" ON "tasks" USING btree ("project_id","stage_id","project_position");--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_position" CHECK ("project_position" >= 0);