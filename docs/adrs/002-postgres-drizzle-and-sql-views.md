# ADR-002: PostgreSQL with Drizzle ORM and Analytical SQL Views

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

PostgreSQL is a required non-functional constraint (NFR-6). The application needs:
- Reliable daily logging with strict constraints (`fatigue_level` 1–10, linked activity fatigue check-ins per [ADR-006](006-activity-fatigue-checkins-over-impact-scale.md) replacing the original `impact_level` 1–5 scale, unique event conversion)
- Time-series analytical queries (rolling 14-day baselines, crash detection, and Day 0..+3 lag correlations)
- Safe, transparent direct SQL access for Google Antigravity ad-hoc analysis

We needed to choose how the TypeScript API interacts with PostgreSQL and where analytical calculations live.

## Decision

1. Use **Drizzle ORM** (`drizzle-orm` + `drizzle-kit`) for TypeScript schema definitions, type-safe CRUD queries, and versioned SQL table migrations (keeping `DATE` columns string-typed via `mode: 'string'`), plus a shared PostgreSQL `BEFORE UPDATE` trigger (`set_updated_at()`) so `updated_at` stays accurate on every update path without relying on manual ORM assignments.
2. Manage SQL views (`v_unified_timeline` in MVP Phase 3, plus post-MVP analytical views once finalized in Phase 4) via an idempotent startup SQL file (`apps/api/src/db/views.sql`). Before running pending Drizzle table migrations, the startup runner drops managed views (`DROP VIEW IF EXISTS ... CASCADE`) so PostgreSQL never blocks `ALTER TABLE` / column-type migrations on view dependencies, then immediately re-executes `views.sql` after migrations to recreate all views in dependency order and reapply `SELECT` grants for `fatigue_readonly`.
3. Store explicit New Zealand (`Pacific/Auckland`) calendar dates (`DATE`) alongside timestamps (`TIMESTAMPTZ`) on daily logs, with PostgreSQL configured via `ALTER DATABASE ... SET timezone TO 'Pacific/Auckland'` so calendar-day queries and future lag joins remain exact across NZST/NZDT daylight saving transitions (per NFR-12).
4. **Calendar Date, Domain Timestamp & Audit Timestamp on `fatigue_entries`:** `entry_date` (`DATE`, `Pacific/Auckland`) is the sole source of truth for which calendar day a fatigue check-in belongs to (grouping, timelines, daily summaries, and Phase 5 analytics). `occurred_at` (`TIMESTAMPTZ NULL`) is the optional, editable **domain timestamp** representing the wall-clock instant on `entry_date` when the fatigue state actually occurred (`NULL` for date + `time_of_day`-bucket-only entries such as prior-day or untimed retroactive logs; defaulted from `started_at`/`ended_at` for inline activity check-ins and validated to fall on `entry_date` in `Pacific/Auckland` whenever non-null). `recorded_at` (`TIMESTAMPTZ NOT NULL DEFAULT now()`) is strictly an **immutable audit timestamp** recording when the check-in was entered. Disagreement between `entry_date`/`occurred_at` and `recorded_at` on retroactive entries is intentional and valid: `recorded_at` is preserved unaltered on edits for audit inspection and secondary tie-breaking, while UI views, chronology checks, and `v_unified_timeline` rely exclusively on `occurred_at` (never misrepresenting `recorded_at` as when the fatigue occurred).

## Alternatives Considered

### 1. Prisma ORM
- **Pros:** Popular schema DSL and studio UI.
- **Cons:** Historically introduces native binary/OpenSSL engine friction in Alpine Docker images and handles PostgreSQL window functions / analytical views less transparently than SQL-first Drizzle.

### 2. Raw `pg` Queries Without an ORM
- **Pros:** Maximum SQL control, zero ORM abstraction.
- **Cons:** Repetitive boilerplate for mapping rows and maintaining TypeScript types across tables, increasing risk of subtle typos in an AI-maintained codebase.

### 3. Computing All Rolling Baselines & Lag Correlations in Application JS/TS
- **Pros:** Everything stays in TypeScript.
- **Cons:** Duplicates logic if Google Antigravity runs ad-hoc SQL directly against PostgreSQL, risking mismatched crash definitions between the UI and AI analyses.

## Consequences

- **Positive:** Zero binary engine issues in Docker; SQL migrations are plain readable `.sql` files; both the Fastify API and Antigravity's read-only SQL queries share the exact same crash rules and lag window math via SQL views.
- **Trade-off:** Updating view definitions requires editing `views.sql` and verifying downstream dependencies and `fatigue_readonly` grants via automated tests.
