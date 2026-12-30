CREATE TABLE "event_completions" (
	"event_id" uuid NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "event_completions_event_id_date_pk" PRIMARY KEY("event_id","date")
);
--> statement-breakpoint
ALTER TABLE "event_completions" ADD CONSTRAINT "event_completions_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;