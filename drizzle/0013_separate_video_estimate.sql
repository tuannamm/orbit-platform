ALTER TABLE "tasks" DROP CONSTRAINT "tasks_duration_step";--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_video_range" CHECK ("video_seconds" is null or "video_seconds" between 1 and 86400);--> statement-breakpoint
-- Previous imports copied the rounded runtime into duration_minutes. Preserve existing timed slots.
UPDATE "tasks" SET "duration_minutes" = NULL WHERE "video_seconds" IS NOT NULL AND "start_time" IS NULL AND "duration_minutes" = ("video_seconds" + 59) / 60;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_duration_step" CHECK ("duration_minutes" is null or "duration_minutes" % 15 = 0 or ("start_time" is not null and "video_seconds" is not null and "duration_minutes" = ("video_seconds" + 59) / 60));