CREATE TABLE "task_moves" (
	"task_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"moved_on" date NOT NULL,
	CONSTRAINT "task_moves_task_id_from_date_to_date_pk" PRIMARY KEY("task_id","from_date","to_date")
);
--> statement-breakpoint
ALTER TABLE "task_moves" ADD CONSTRAINT "task_moves_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_moves_to_idx" ON "task_moves" USING btree ("to_date");
--> statement-breakpoint
CREATE FUNCTION record_task_move() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.planned_date < OLD.planned_date THEN
    -- Returning to a former day cancels postponements from that day onward.
    DELETE FROM task_moves WHERE task_id = NEW.id AND
      (from_date >= NEW.planned_date OR to_date >= date_trunc('week', NEW.planned_date::timestamp)::date + 7);
  ELSIF OLD.completed_at IS NULL AND NEW.completed_at IS NULL THEN
    INSERT INTO task_moves (task_id, from_date, to_date, moved_on)
    VALUES (NEW.id, OLD.planned_date, NEW.planned_date, (current_timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER task_planned_date_move AFTER UPDATE OF planned_date ON tasks
FOR EACH ROW WHEN (OLD.planned_date <> NEW.planned_date AND OLD.deleted_at IS NULL AND NEW.deleted_at IS NULL)
EXECUTE FUNCTION record_task_move();
