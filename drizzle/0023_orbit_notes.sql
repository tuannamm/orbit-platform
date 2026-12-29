CREATE TABLE "note_folders" (
	"user_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	CONSTRAINT "note_folders_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "note_folder_name" CHECK (char_length(btrim("name")) between 1 and 60),
	CONSTRAINT "note_folder_parent" CHECK ("parent_id" <> "id")
);
--> statement-breakpoint
CREATE TABLE "note_tag_links" (
	"user_id" text NOT NULL,
	"note_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "note_tag_links_user_id_note_id_tag_id_pk" PRIMARY KEY("user_id","note_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "note_tags" (
	"user_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "note_tags_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "note_tag_name" CHECK (char_length(btrim("name")) between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"user_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"folder_id" uuid,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "notes_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "note_content" CHECK (char_length("title") <= 200 and char_length("body") <= 100000 and ("title" <> '' or "body" <> ''))
);
--> statement-breakpoint
ALTER TABLE "note_folders" ADD CONSTRAINT "note_folders_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_folders" ADD CONSTRAINT "note_folders_user_id_parent_id_note_folders_user_id_id_fk" FOREIGN KEY ("user_id","parent_id") REFERENCES "public"."note_folders"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_tag_links" ADD CONSTRAINT "note_tag_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_tag_links" ADD CONSTRAINT "note_tag_links_user_id_note_id_notes_user_id_id_fk" FOREIGN KEY ("user_id","note_id") REFERENCES "public"."notes"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_tag_links" ADD CONSTRAINT "note_tag_links_user_id_tag_id_note_tags_user_id_id_fk" FOREIGN KEY ("user_id","tag_id") REFERENCES "public"."note_tags"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_tags" ADD CONSTRAINT "note_tags_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_user_id_folder_id_note_folders_user_id_id_fk" FOREIGN KEY ("user_id","folder_id") REFERENCES "public"."note_folders"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "note_folders_name_idx" ON "note_folders" USING btree ("user_id",coalesce("parent_id"::text, ''),lower("name"));--> statement-breakpoint
CREATE INDEX "note_tag_links_tag_idx" ON "note_tag_links" USING btree ("user_id","tag_id");--> statement-breakpoint
CREATE UNIQUE INDEX "note_tags_name_idx" ON "note_tags" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "notes_active_idx" ON "notes" USING btree ("user_id","updated_at") WHERE "deleted_at" is null;