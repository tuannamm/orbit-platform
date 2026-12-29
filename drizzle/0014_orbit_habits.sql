CREATE TABLE "habit_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"habit_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 3) NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habit_entry_amount" CHECK ("amount" >= 0 and "amount" <> 'NaN')
);
--> statement-breakpoint
CREATE TABLE "habit_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habit_group_name" CHECK (char_length(btrim("name")) between 1 and 80)
);
--> statement-breakpoint
CREATE TABLE "habits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"group_id" uuid,
	"category_id" uuid,
	"category_undo_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"direction" text NOT NULL,
	"measure" text NOT NULL,
	"period" text NOT NULL,
	"target" numeric(14, 3) NOT NULL,
	"unit" text,
	"start_date" date NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "habit_name" CHECK (char_length(btrim("name")) between 1 and 120),
	CONSTRAINT "habit_target" CHECK ("target" <> 'NaN' and (("direction" = 'build' and "target" > 0) or ("direction" = 'limit' and "target" >= 0))),
	CONSTRAINT "habit_measure" CHECK ("measure" in ('check','quantity','duration')),
	CONSTRAINT "habit_period" CHECK ("period" in ('day','week','month'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "habit_groups_owner_idx" ON "habit_groups" USING btree ("user_id","id");--> statement-breakpoint
ALTER TABLE "habit_entries" ADD CONSTRAINT "habit_entries_habit_id_habits_id_fk" FOREIGN KEY ("habit_id") REFERENCES "public"."habits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habit_groups" ADD CONSTRAINT "habit_groups_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habits_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "habits" ADD CONSTRAINT "habits_user_id_group_id_habit_groups_user_id_id_fk" FOREIGN KEY ("user_id","group_id") REFERENCES "public"."habit_groups"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "habit_entries_day_idx" ON "habit_entries" USING btree ("habit_id","date");--> statement-breakpoint
CREATE INDEX "habits_owner_idx" ON "habits" USING btree ("user_id","group_id","position");