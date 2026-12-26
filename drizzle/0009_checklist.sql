ALTER TABLE "task_series" ADD COLUMN "checklist" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "checklist" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_checklist_array" CHECK (jsonb_typeof("checklist") = 'array' and jsonb_array_length("checklist") <= 50);--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_checklist_array" CHECK (jsonb_typeof("checklist") = 'array' and jsonb_array_length("checklist") <= 50);