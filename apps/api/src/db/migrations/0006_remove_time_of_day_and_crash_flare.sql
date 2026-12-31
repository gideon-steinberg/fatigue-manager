DROP INDEX IF EXISTS "idx_fatigue_entries_crash";
--> statement-breakpoint
ALTER TABLE "fatigue_entries" DROP CONSTRAINT IF EXISTS "chk_fatigue_entries_time_of_day";
--> statement-breakpoint
ALTER TABLE "fatigue_entries" DROP COLUMN IF EXISTS "time_of_day";
--> statement-breakpoint
ALTER TABLE "fatigue_entries" DROP COLUMN IF EXISTS "is_crash_flare";
--> statement-breakpoint
ALTER TABLE "activity_logs" DROP CONSTRAINT IF EXISTS "chk_activity_logs_time_of_day";
--> statement-breakpoint
ALTER TABLE "activity_logs" DROP COLUMN IF EXISTS "time_of_day";
