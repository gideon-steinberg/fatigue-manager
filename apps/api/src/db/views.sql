-- Fatigue Manager managed SQL views & fatigue_readonly grants.
-- Executed idempotently on API startup immediately after Drizzle migrations
-- (after managed views have been dropped via migrate.ts).
-- Phase 3 adds v_unified_timeline; Phase 4 adds finalized analytical views.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fatigue_readonly') THEN
    GRANT USAGE ON SCHEMA public TO fatigue_readonly;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO fatigue_readonly;
    GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO fatigue_readonly;
  END IF;
END
$$;

COMMIT;
