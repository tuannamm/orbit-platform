CREATE TABLE "lingo_entries" (
	"user_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"exam" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"document" jsonb NOT NULL,
	"topic" text DEFAULT '' NOT NULL,
	"level" smallint,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lingo_entries_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "lingo_entries_exam_check" CHECK ("lingo_entries"."exam" in ('ielts', 'hsk')),
	CONSTRAINT "lingo_entries_kind_check" CHECK ("lingo_entries"."kind" in ('grammar', 'pattern', 'mistake', 'idea') and ("lingo_entries"."exam" = 'ielts' or "lingo_entries"."kind" <> 'idea')),
	CONSTRAINT "lingo_entries_title_check" CHECK (length(trim("lingo_entries"."title")) between 1 and 200),
	CONSTRAINT "lingo_entries_body_check" CHECK (length("lingo_entries"."body") <= 100000),
	CONSTRAINT "lingo_entries_level_check" CHECK ("lingo_entries"."level" is null or "lingo_entries"."level" between 1 and 7)
);
--> statement-breakpoint
CREATE TABLE "lingo_entry_words" (
	"user_id" text NOT NULL,
	"entry_id" uuid NOT NULL,
	"word_id" uuid NOT NULL,
	CONSTRAINT "lingo_entry_words_user_id_entry_id_word_id_pk" PRIMARY KEY("user_id","entry_id","word_id")
);
--> statement-breakpoint
ALTER TABLE "lingo_entries" ADD CONSTRAINT "lingo_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lingo_entry_words" ADD CONSTRAINT "lingo_entry_words_user_id_entry_id_lingo_entries_user_id_id_fk" FOREIGN KEY ("user_id","entry_id") REFERENCES "public"."lingo_entries"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lingo_entry_words" ADD CONSTRAINT "lingo_entry_words_user_id_word_id_lingo_words_user_id_id_fk" FOREIGN KEY ("user_id","word_id") REFERENCES "public"."lingo_words"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lingo_entries_user_exam_updated_idx" ON "lingo_entries" USING btree ("user_id","exam","updated_at");--> statement-breakpoint
CREATE INDEX "lingo_entry_words_user_word_idx" ON "lingo_entry_words" USING btree ("user_id","word_id");