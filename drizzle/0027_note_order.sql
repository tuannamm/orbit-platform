ALTER TABLE "notes" ADD COLUMN "position" integer;
--> statement-breakpoint
WITH ranked AS (
  SELECT user_id, id, row_number() OVER (PARTITION BY user_id ORDER BY updated_at DESC, id) AS rank
  FROM notes WHERE deleted_at IS NULL
)
UPDATE notes n SET position = ranked.rank
FROM ranked WHERE n.user_id = ranked.user_id AND n.id = ranked.id;
