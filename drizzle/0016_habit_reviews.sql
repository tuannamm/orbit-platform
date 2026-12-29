CREATE TABLE "habit_reviews" (
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"habit_ids" uuid[] NOT NULL,
	"zero_ids" uuid[] NOT NULL,
	"note" text NOT NULL,
	"closed_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habit_reviews_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
ALTER TABLE "habit_reviews" ADD CONSTRAINT "habit_reviews_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;