CREATE TABLE "lingo_words" (
	"user_id" text NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"exam" text NOT NULL,
	"term" text NOT NULL,
	"reading" text DEFAULT '' NOT NULL,
	"meaning" text NOT NULL,
	"part_of_speech" text DEFAULT '' NOT NULL,
	"topic" text DEFAULT '' NOT NULL,
	"level" smallint,
	"skills" text[] DEFAULT '{}' NOT NULL,
	"collocations" text DEFAULT '' NOT NULL,
	"synonyms" text DEFAULT '' NOT NULL,
	"word_family" text DEFAULT '' NOT NULL,
	"measure_word" text DEFAULT '' NOT NULL,
	"example" text DEFAULT '' NOT NULL,
	"example_reading" text DEFAULT '' NOT NULL,
	"example_translation" text DEFAULT '' NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"box" smallint DEFAULT 0 NOT NULL,
	"due_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lingo_words_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "lingo_words_exam_check" CHECK ("lingo_words"."exam" in ('ielts', 'hsk')),
	CONSTRAINT "lingo_words_level_check" CHECK ("lingo_words"."level" is null or "lingo_words"."level" between 1 and 7),
	CONSTRAINT "lingo_words_box_check" CHECK ("lingo_words"."box" between 0 and 6),
	CONSTRAINT "lingo_words_term_check" CHECK (length(trim("lingo_words"."term")) > 0),
	CONSTRAINT "lingo_words_meaning_check" CHECK (length(trim("lingo_words"."meaning")) > 0)
);
--> statement-breakpoint
ALTER TABLE "lingo_words" ADD CONSTRAINT "lingo_words_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lingo_words_user_exam_due_idx" ON "lingo_words" USING btree ("user_id","exam","due_on");