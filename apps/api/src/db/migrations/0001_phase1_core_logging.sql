CREATE TABLE IF NOT EXISTS "activity_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "default_impact" smallint,
  "category" text,
  "default_duration_minutes" integer,
  "notes" text,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_activity_templates_name_nonempty" CHECK (length(trim("name")) > 0),
  CONSTRAINT "chk_activity_templates_kind" CHECK ("kind" IN ('draining', 'restorative')),
  CONSTRAINT "chk_activity_templates_default_impact" CHECK ("default_impact" IS NULL OR "default_impact" BETWEEN 1 AND 5),
  CONSTRAINT "chk_activity_templates_default_duration" CHECK ("default_duration_minutes" IS NULL OR "default_duration_minutes" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_activity_templates_active_name"
ON "activity_templates" (lower(trim("name")), "kind")
WHERE "archived_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_activity_templates_kind_active"
ON "activity_templates" ("kind")
WHERE "archived_at" IS NULL;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_activity_templates_updated_at" ON "activity_templates";
--> statement-breakpoint
CREATE TRIGGER "trg_activity_templates_updated_at"
BEFORE UPDATE ON "activity_templates"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "activity_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "status" text DEFAULT 'completed' NOT NULL,
  "activity_date" date NOT NULL,
  "started_at" timestamp with time zone,
  "ended_at" timestamp with time zone,
  "time_of_day" text,
  "activity_template_id" uuid REFERENCES "activity_templates"("id") ON DELETE SET NULL,
  "activity_name" text NOT NULL,
  "kind" text NOT NULL,
  "category" text,
  "impact_level" smallint,
  "duration_minutes" integer,
  "notes" text,
  "source_event_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_activity_logs_status" CHECK ("status" IN ('in_progress', 'completed')),
  CONSTRAINT "chk_activity_logs_name_nonempty" CHECK (length(trim("activity_name")) > 0),
  CONSTRAINT "chk_activity_logs_kind" CHECK ("kind" IN ('draining', 'restorative')),
  CONSTRAINT "chk_activity_logs_time_of_day" CHECK ("time_of_day" IS NULL OR "time_of_day" IN ('morning', 'afternoon', 'evening', 'night')),
  CONSTRAINT "chk_activity_logs_duration" CHECK ("duration_minutes" IS NULL OR "duration_minutes" > 0),
  CONSTRAINT "chk_activity_logs_status_fields" CHECK (
    ("status" = 'completed' AND "impact_level" BETWEEN 1 AND 5)
    OR
    ("status" = 'in_progress' AND "impact_level" IS NULL AND "started_at" IS NOT NULL AND "ended_at" IS NULL AND "duration_minutes" IS NULL AND "source_event_id" IS NULL)
  ),
  CONSTRAINT "chk_activity_logs_time_order" CHECK ("ended_at" IS NULL OR ("started_at" IS NOT NULL AND "ended_at" >= "started_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_activity_logs_single_in_progress"
ON "activity_logs" ((1))
WHERE "status" = 'in_progress';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_activity_logs_date_kind"
ON "activity_logs" ("activity_date" DESC, "kind")
WHERE "status" = 'completed';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_activity_logs_template_date"
ON "activity_logs" ("activity_template_id", "activity_date" DESC)
WHERE "activity_template_id" IS NOT NULL AND "status" = 'completed';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_activity_logs_source_event"
ON "activity_logs" ("source_event_id")
WHERE "source_event_id" IS NOT NULL;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_activity_logs_updated_at" ON "activity_logs";
--> statement-breakpoint
CREATE TRIGGER "trg_activity_logs_updated_at"
BEFORE UPDATE ON "activity_logs"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daily_factor_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "category" text,
  "notes" text,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_daily_factor_templates_name_nonempty" CHECK (length(trim("name")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_daily_factor_templates_active_name"
ON "daily_factor_templates" (lower(trim("name")))
WHERE "archived_at" IS NULL;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_daily_factor_templates_updated_at" ON "daily_factor_templates";
--> statement-breakpoint
CREATE TRIGGER "trg_daily_factor_templates_updated_at"
BEFORE UPDATE ON "daily_factor_templates"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "daily_context_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "entry_date" date NOT NULL,
  "factor_template_id" uuid REFERENCES "daily_factor_templates"("id") ON DELETE SET NULL,
  "label" text NOT NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_daily_context_entries_label_nonempty" CHECK (length(trim("label")) > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_daily_context_entries_date"
ON "daily_context_entries" ("entry_date" DESC, "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_daily_context_entries_template_date"
ON "daily_context_entries" ("factor_template_id", "entry_date" DESC)
WHERE "factor_template_id" IS NOT NULL;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_daily_context_entries_updated_at" ON "daily_context_entries";
--> statement-breakpoint
CREATE TRIGGER "trg_daily_context_entries_updated_at"
BEFORE UPDATE ON "daily_context_entries"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
