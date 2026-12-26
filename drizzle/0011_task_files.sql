CREATE UNIQUE INDEX "tasks_owner_idx" ON "tasks" USING btree ("user_id","id");--> statement-breakpoint
CREATE TABLE "task_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"task_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "task_files_name_length" CHECK (char_length(btrim("name")) >= 1 and char_length("name") <= 200),
	CONSTRAINT "task_files_type" CHECK ("type" in ('image/jpeg','image/png','image/webp','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
	CONSTRAINT "task_files_size_range" CHECK ("size" >= 1 and "size" <= 20971520),
	CONSTRAINT "task_files_dimensions" CHECK (("width" is null and "height" is null) or ("width" >= 1 and "width" <= 2000 and "height" >= 1 and "height" <= 2000)),
	CONSTRAINT "task_files_status" CHECK ("status" in ('pending','ready','deleting')),
	CONSTRAINT "task_files_position" CHECK ("position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "task_files" ADD CONSTRAINT "task_files_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_files" ADD CONSTRAINT "task_files_user_id_task_id_tasks_user_id_id_fk" FOREIGN KEY ("user_id","task_id") REFERENCES "public"."tasks"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_files_task_idx" ON "task_files" USING btree ("user_id","task_id","position");--> statement-breakpoint
CREATE INDEX "task_files_cleanup_idx" ON "task_files" USING btree ("status","created_at","deleted_at");