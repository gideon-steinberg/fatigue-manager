ALTER TABLE "activity_templates" DROP CONSTRAINT IF EXISTS "chk_activity_templates_default_impact";
--> statement-breakpoint
ALTER TABLE "activity_templates" DROP COLUMN IF EXISTS "default_impact";
--> statement-breakpoint
ALTER TABLE "activity_templates" DROP CONSTRAINT IF EXISTS "chk_activity_templates_kind";
--> statement-breakpoint
ALTER TABLE "activity_templates" ADD CONSTRAINT "chk_activity_templates_kind" CHECK ("kind" IN ('draining', 'restorative', 'neutral'));
--> statement-breakpoint
ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "chk_activity_logs_status_fields";
--> statement-breakpoint
ALTER TABLE "activity_logs" DROP COLUMN IF EXISTS "impact_level";
--> statement-breakpoint
ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "chk_activity_logs_kind";
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "chk_activity_logs_kind" CHECK ("kind" IN ('draining', 'restorative', 'neutral'));
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "start_fatigue_entry_id" uuid REFERENCES "fatigue_entries"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD COLUMN IF NOT EXISTS "end_fatigue_entry_id" uuid REFERENCES "fatigue_entries"("id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "chk_activity_logs_status_fields" CHECK (
  "status" = 'completed'
  OR
  ("status" = 'in_progress' AND "end_fatigue_entry_id" IS NULL AND "started_at" IS NOT NULL AND "ended_at" IS NULL AND "duration_minutes" IS NULL AND "source_event_id" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "chk_activity_logs_distinct_fatigue_entries" CHECK (
  "start_fatigue_entry_id" IS NULL OR "end_fatigue_entry_id" IS NULL OR "start_fatigue_entry_id" <> "end_fatigue_entry_id"
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_activity_logs_start_fatigue"
ON "activity_logs" ("start_fatigue_entry_id")
WHERE "start_fatigue_entry_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_activity_logs_end_fatigue"
ON "activity_logs" ("end_fatigue_entry_id")
WHERE "end_fatigue_entry_id" IS NOT NULL;
