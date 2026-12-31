ALTER TABLE "activity_logs" ADD COLUMN "times_are_estimated" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "chk_activity_logs_estimated_times" CHECK (NOT "times_are_estimated" OR "started_at" IS NOT NULL);
