-- Fatigue Manager managed SQL views & fatigue_readonly grants.
-- Executed idempotently on API startup immediately after Drizzle migrations
-- (after managed views have been dropped via migrate.ts).
-- Phase 3 defines v_unified_timeline; Phase 5 adds finalized analytical views.

BEGIN;

CREATE OR REPLACE VIEW v_unified_timeline AS
SELECT
  'fatigue'::text AS item_type,
  f.id AS item_id,
  f.entry_date AS item_date,
  f.occurred_at AS item_time,
  f.recorded_at AS recorded_at,
  ('Fatigue ' || f.fatigue_level::text)::text AS title,
  f.fatigue_level AS fatigue_level,
  NULL::smallint AS start_fatigue_level,
  NULL::smallint AS end_fatigue_level,
  NULL::uuid AS start_fatigue_entry_id,
  NULL::uuid AS end_fatigue_entry_id,
  false AS times_are_estimated,
  NULL::text AS expected_outcome,
  NULL::text AS category,
  f.notes AS notes
FROM fatigue_entries f

UNION ALL

SELECT
  'activity'::text AS item_type,
  l.id AS item_id,
  l.activity_date AS item_date,
  l.started_at AS item_time,
  l.created_at AS recorded_at,
  l.activity_name AS title,
  NULL::smallint AS fatigue_level,
  fe_start.fatigue_level AS start_fatigue_level,
  fe_end.fatigue_level AS end_fatigue_level,
  l.start_fatigue_entry_id AS start_fatigue_entry_id,
  l.end_fatigue_entry_id AS end_fatigue_entry_id,
  l.times_are_estimated AS times_are_estimated,
  l.kind AS expected_outcome,
  l.category AS category,
  l.notes AS notes
FROM activity_logs l
LEFT JOIN fatigue_entries fe_start ON fe_start.id = l.start_fatigue_entry_id
LEFT JOIN fatigue_entries fe_end ON fe_end.id = l.end_fatigue_entry_id
WHERE l.status = 'completed'

UNION ALL

SELECT
  'event'::text AS item_type,
  e.id AS item_id,
  e.event_date AS item_date,
  CASE
    WHEN e.start_time IS NOT NULL THEN (e.event_date + e.start_time) AT TIME ZONE 'Pacific/Auckland'
    ELSE NULL::timestamptz
  END AS item_time,
  e.created_at AS recorded_at,
  e.title AS title,
  NULL::smallint AS fatigue_level,
  NULL::smallint AS start_fatigue_level,
  NULL::smallint AS end_fatigue_level,
  NULL::uuid AS start_fatigue_entry_id,
  NULL::uuid AS end_fatigue_entry_id,
  false AS times_are_estimated,
  e.kind AS expected_outcome,
  NULL::text AS category,
  e.notes AS notes
FROM upcoming_events e
WHERE e.status = 'upcoming'

UNION ALL

SELECT
  'daily_context'::text AS item_type,
  d.id AS item_id,
  d.entry_date AS item_date,
  NULL::timestamptz AS item_time,
  d.created_at AS recorded_at,
  d.label AS title,
  NULL::smallint AS fatigue_level,
  NULL::smallint AS start_fatigue_level,
  NULL::smallint AS end_fatigue_level,
  NULL::uuid AS start_fatigue_entry_id,
  NULL::uuid AS end_fatigue_entry_id,
  false AS times_are_estimated,
  NULL::text AS expected_outcome,
  NULL::text AS category,
  d.notes AS notes
FROM daily_context_entries d;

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
