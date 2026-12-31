CREATE TABLE IF NOT EXISTS "upcoming_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "title" text NOT NULL,
  "event_date" date NOT NULL,
  "start_time" time,
  "kind" text DEFAULT 'draining' NOT NULL,
  "activity_template_id" uuid REFERENCES "activity_templates"("id") ON DELETE SET NULL,
  "status" text DEFAULT 'upcoming' NOT NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_upcoming_events_title_nonempty" CHECK (length(trim("title")) > 0),
  CONSTRAINT "chk_upcoming_events_kind" CHECK ("kind" IN ('draining', 'restorative', 'neutral')),
  CONSTRAINT "chk_upcoming_events_status" CHECK ("status" IN ('upcoming', 'converted', 'completed_without_log', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_upcoming_events_status_date"
ON "upcoming_events" ("status", "event_date" ASC);
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_upcoming_events_updated_at" ON "upcoming_events";
--> statement-breakpoint
CREATE TRIGGER "trg_upcoming_events_updated_at"
BEFORE UPDATE ON "upcoming_events"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
ALTER TABLE "activity_logs"
  ADD CONSTRAINT "fk_activity_logs_source_event"
  FOREIGN KEY ("source_event_id")
  REFERENCES "upcoming_events"("id")
  ON DELETE SET NULL;
