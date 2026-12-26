ALTER TABLE "tasks" ADD CONSTRAINT "tasks_duration_step" CHECK ("duration_minutes" is null or "duration_minutes" % 15 = 0);--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_duration_step" CHECK ("duration_minutes" is null or "duration_minutes" % 15 = 0);
