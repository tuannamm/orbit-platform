ALTER TABLE "user_settings" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;
--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_locale" CHECK ("locale" IN ('en', 'vi'));
