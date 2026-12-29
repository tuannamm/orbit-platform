ALTER TABLE "journal_entries" ADD COLUMN "mood" integer;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;