ALTER TABLE "fatigue_entries" ADD COLUMN "occurred_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "fatigue_entries"
SET "occurred_at" = "recorded_at"
WHERE "occurred_at" IS NULL
  AND ("recorded_at" AT TIME ZONE 'Pacific/Auckland')::date = "entry_date";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_fatigue_entries_date_recorded";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_fatigue_entries_date_occurred"
ON "fatigue_entries" ("entry_date" DESC, "occurred_at" DESC NULLS LAST, "recorded_at" DESC);
