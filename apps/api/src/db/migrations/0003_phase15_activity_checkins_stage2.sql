DO $$
DECLARE
  unmigrated_count integer;
BEGIN
  SELECT COUNT(*) INTO unmigrated_count
  FROM "activity_logs"
  WHERE "status" = 'completed' AND "end_fatigue_entry_id" IS NULL;

  IF unmigrated_count > 0 THEN
    RAISE EXCEPTION 'Cannot apply Phase 1.5 Stage 2 constraint: % completed activity_logs row(s) still have end_fatigue_entry_id IS NULL. Complete backfill before running migration 0003.', unmigrated_count;
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "chk_activity_logs_status_fields";
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "chk_activity_logs_status_fields" CHECK (
  ("status" = 'completed' AND "end_fatigue_entry_id" IS NOT NULL)
  OR
  ("status" = 'in_progress' AND "end_fatigue_entry_id" IS NULL AND "started_at" IS NOT NULL AND "ended_at" IS NULL AND "duration_minutes" IS NULL AND "source_event_id" IS NULL)
);
