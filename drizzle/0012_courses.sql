ALTER TABLE "tasks" DROP CONSTRAINT "tasks_duration_step";--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "course" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "video_seconds" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_duration_step" CHECK (case when "video_seconds" is null then "duration_minutes" is null or "duration_minutes" % 15 = 0 else "video_seconds" between 1 and 86400 and "duration_minutes" is not null and "duration_minutes" = ("video_seconds" + 59) / 60 end);