CREATE TABLE "habit_samples" (
	"user_id" text PRIMARY KEY NOT NULL,
	"habit_ids" uuid[] NOT NULL,
	"group_ids" uuid[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "habit_samples" ADD CONSTRAINT "habit_samples_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;