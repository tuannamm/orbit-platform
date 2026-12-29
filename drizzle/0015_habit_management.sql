CREATE TABLE "habit_goal_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"habit_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"measure" text NOT NULL,
	"period" text NOT NULL,
	"target" numeric(14, 3) NOT NULL,
	"unit" text,
	"start_date" date NOT NULL,
	"frequency" text DEFAULT 'daily' NOT NULL,
	"days" integer[] DEFAULT '{}'::integer[] NOT NULL,
	"interval_days" integer DEFAULT 1 NOT NULL,
	"replaced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "frequency" text DEFAULT 'daily' NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "days" integer[] DEFAULT '{}'::integer[] NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "interval_days" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "step" numeric(14, 3) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "icon" text DEFAULT 'circle-check' NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "color" text DEFAULT 'violet' NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "habits" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "habit_goal_history" ADD CONSTRAINT "habit_goal_history_habit_id_habits_id_fk" FOREIGN KEY ("habit_id") REFERENCES "public"."habits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "habit_goal_replaced_idx" ON "habit_goal_history" USING btree ("habit_id","replaced_at");--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habit_step" CHECK ("step" > 0 and "step" <> 'NaN');--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habit_frequency" CHECK ("frequency" in ('daily','weekdays','monthdays','interval') and "interval_days" between 1 and 365);--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habit_color" CHECK ("color" in ('teal','blue','violet','pink','red','orange','yellow','slate'));