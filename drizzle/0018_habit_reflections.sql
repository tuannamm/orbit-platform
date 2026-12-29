CREATE TABLE "habit_reflections" (
	"user_id" text NOT NULL,
	"period" text NOT NULL,
	"start" date NOT NULL,
	"note" text NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	CONSTRAINT "habit_reflections_user_id_period_start_pk" PRIMARY KEY("user_id","period","start"),
	CONSTRAINT "habit_reflection_period" CHECK ("period" in ('week', 'month'))
);
--> statement-breakpoint
ALTER TABLE "habit_reflections" ADD CONSTRAINT "habit_reflections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;