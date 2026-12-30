CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_settings" (
  "id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
  "theme" text DEFAULT 'light' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_user_settings_singleton" CHECK ("id" = 1),
  CONSTRAINT "chk_user_settings_theme" CHECK ("theme" IN ('light', 'dark'))
);
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_user_settings_updated_at" ON "user_settings";
--> statement-breakpoint
CREATE TRIGGER "trg_user_settings_updated_at"
BEFORE UPDATE ON "user_settings"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
INSERT INTO "user_settings" ("id", "theme")
VALUES (1, 'light')
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "fatigue_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "entry_date" date NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  "time_of_day" text NOT NULL,
  "fatigue_level" smallint NOT NULL,
  "is_crash_flare" boolean DEFAULT false NOT NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "chk_fatigue_entries_time_of_day" CHECK ("time_of_day" IN ('morning', 'afternoon', 'evening', 'night')),
  CONSTRAINT "chk_fatigue_entries_level" CHECK ("fatigue_level" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_fatigue_entries_date_recorded"
ON "fatigue_entries" ("entry_date" DESC, "recorded_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_fatigue_entries_crash"
ON "fatigue_entries" ("entry_date")
WHERE "is_crash_flare" = true;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_fatigue_entries_updated_at" ON "fatigue_entries";
--> statement-breakpoint
CREATE TRIGGER "trg_fatigue_entries_updated_at"
BEFORE UPDATE ON "fatigue_entries"
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();
