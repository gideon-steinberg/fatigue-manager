# Fatigue Manager — Data Model & PostgreSQL Schema

> **Status:** Updated Architecture Baseline (Phase 1.6 Complete — Migration `0004` `times_are_estimated` & Chronology Checks Implemented; see [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md))  
> **Database:** PostgreSQL 18 (managed via Drizzle ORM + SQL migrations)

---

## 1. Modeling Principles

1. **Explicit New Zealand Calendar Dates (`DATE`) + Exact Timestamps (`TIMESTAMPTZ`):**
   - Per NFR-12, Fatigue Manager runs exclusively in the **New Zealand timezone (`Pacific/Auckland`)**, automatically accounting for daylight saving transitions between **NZST (`UTC+12`)** and **NZDT (`UTC+13`)** via IANA timezone rules (including 23-hour spring-forward and 25-hour fall-back days).
   - Daily fatigue patterns, timelines, and lag windows (`Day +1`, `+2`, `+3`) are anchored to **New Zealand (`Pacific/Auckland`) calendar days**, not raw 24-hour UTC offsets.
   - Storing `entry_date DATE` (`fatigue_entries`, `daily_context_entries`) and `activity_date DATE` (`activity_logs`) explicitly (derived using `Pacific/Auckland`, never UTC date slicing or hardcoded `+12`/`+13` offsets) alongside timestamps (`occurred_at` and `recorded_at` on `fatigue_entries`; optional `started_at` and `ended_at` on `activity_logs`) prevents midnight and DST boundary bugs and makes SQL date arithmetic (`activity_date + INTERVAL '1 day'`) exact and index-friendly across DST transitions.
   - **Design Decision — `entry_date`, `occurred_at` Domain Timestamp & `recorded_at` Audit Log (see [ADR-002](adrs/002-postgres-drizzle-and-sql-views.md)):** On `fatigue_entries`, `entry_date` is the **sole source of truth** for which calendar day a check-in belongs to (timeline placement, daily rollups, and Phase 5 analytics). `occurred_at` (`TIMESTAMPTZ NULL`, added in migration `0005`) is the optional, editable **domain timestamp** recording when the fatigue state actually occurred on `entry_date` in `Pacific/Auckland` (`NULL` for date + `time_of_day`-bucket-only retroactive check-ins; automatically defaulted from `started_at` / `ended_at` on inline activity check-ins). `recorded_at` (`TIMESTAMPTZ NOT NULL DEFAULT now()`) serves strictly as an **immutable audit timestamp** recording when the entry was logged. Disagreement between `entry_date`/`occurred_at` and `recorded_at` on retroactive entries is valid and intentionally preserved (never overwritten on edits).
   - PostgreSQL is configured with `ALTER DATABASE <db> SET timezone TO 'Pacific/Auckland'` (in addition to container `TZ=Pacific/Auckland` and `PGTZ=Pacific/Auckland`) so every client session—including `node-postgres`—evaluates `CURRENT_DATE` and `AT TIME ZONE 'Pacific/Auckland'` in New Zealand local time year-round.
   - In Drizzle ORM, all `DATE` columns MUST remain string-typed (`mode: 'string'`, returning `YYYY-MM-DD`) so `node-postgres` never coerces calendar dates into JavaScript `Date` objects.
   - **Automatic `updated_at` Maintenance:** A shared PostgreSQL `BEFORE UPDATE` trigger (`set_updated_at()`) is attached to every table with an `updated_at` column so modification timestamps stay accurate across every update path without relying on manual ORM assignments.
2. **Snapshot Preservation, Linked Fatigue Check-Ins & In-Progress Lifecycle on Logs and Daily Context:**
   - `activity_logs` stores `activity_name`, `kind` (expected outcome: `draining` | `restorative` | `neutral`), and optional `category` directly *in addition to* an optional `activity_template_id` foreign key (`ON DELETE SET NULL`). Likewise, `daily_context_entries` stores `label` directly *in addition to* an optional `factor_template_id` foreign key (`ON DELETE SET NULL`).
   - This supports one-off ad-hoc entries cleanly (`*_template_id IS NULL`), guarantees that editing or archiving a reusable template never mutates historical facts, and preserves activity `category` data early for category-level pattern discovery (e.g., Cognitive vs. Physical drains) in Phase 5 and ad-hoc SQL queries.
   - Per [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md), the `1–5` impact scale is removed everywhere. Instead, `activity_logs` links directly to first-class `fatigue_entries` rows via `start_fatigue_entry_id` (optional, `ON DELETE SET NULL`) and `end_fatigue_entry_id` (mandatory for all newly completed activities, `ON DELETE RESTRICT`). A single `fatigue_entries` row may be shared across back-to-back activities (e.g., Activity 1's ending check-in attached as Activity 2's starting check-in), while a single activity cannot point both start and end to the same check-in row.
   - `activity_logs.status` (`in_progress` | `completed`) supports starting an activity with an exact `started_at` timestamp (and optional starting fatigue check-in) and finishing it later by recording or attaching the mandatory ending fatigue check-in. A partial unique index guarantees at most **one** `in_progress` activity at a time, and SQL timeline/analytical views filter strictly to `status = 'completed'`.
3. **Strictly Single-Day Activities, Events & Daily Context + Expected Outcome vs. Observed Fatigue:**
   - Per FR-3, FR-4, and FR-8, logged activities (`activity_date`), upcoming events (`event_date`), and daily context entries (`entry_date`) are all strictly **single-day** records in `Pacific/Auckland`. Activities crossing midnight and multi-day spans are **not supported**; any activity, event, or ongoing condition crossing midnight / a calendar day boundary must be split into separate per-day rows (assisted by an idempotent "Copy from yesterday" endpoint for daily context).
   - `daily_context_entries` intentionally stores no severity/intensity rating or polarity (only `label` and optional `notes`).
   - `upcoming_events` captures expected outcome `kind` (`draining` | `restorative` | `neutral`, defaulting to `draining`) without any `1–5` `expected_impact` field.
   - Converting an event creates a single completed `activity_logs` row with an optional starting fatigue check-in and mandatory ending fatigue check-in (`end_fatigue_entry_id`), linked via `source_event_id` (enforced unique so one event cannot accidentally be converted twice).
4. **Shared SQL Views (MVP Timeline + Post-MVP Analytics):**
   - `v_unified_timeline` is built in MVP (Phase 3) to power chronological inspection and Antigravity exploration.
   - Analytical views (rolling baselines, crash flags, and Day 0..+3 lag windows) are **deferred to Phase 5 (Post-MVP)** so exact statistical formulas can be finalized after real-world data is collected and reviewed on paper (via Phase 4's Printable A4 PDF Export); both the Fastify API and Google Antigravity's read-only SQL queries will then share those views.
   - Views are managed via an idempotent startup SQL script (`apps/api/src/db/views.sql`). Before executing pending Drizzle table migrations, the startup migration runner drops managed views (`DROP VIEW IF EXISTS ... CASCADE`) so PostgreSQL never blocks `ALTER TABLE` migrations on view dependencies, then immediately re-runs `views.sql` after migrations to recreate all views in dependency order and reapply `SELECT` grants for `fatigue_readonly`.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    user_settings {
        smallint id PK "Always 1 (singleton)"
        text theme "light | dark"
        timestamptz updated_at
    }

    fatigue_entries {
        uuid id PK
        date entry_date "Source of truth NZ calendar date (Pacific/Auckland)"
        timestamptz recorded_at "Immutable audit timestamp (when logged; may differ on retroactive entries)"
        timestamptz occurred_at "Nullable editable domain timestamp on entry_date (NULL for bucket-only entries)"
        text time_of_day "morning | afternoon | evening | night"
        smallint fatigue_level "1 (fresh) to 10 (exhausted)"
        boolean is_crash_flare "Manual crash/PEM toggle"
        text notes "Optional"
        timestamptz created_at
        timestamptz updated_at
    }

    activity_templates {
        uuid id PK
        text name "Unique per kind among active templates"
        text kind "draining | restorative | neutral (expected outcome)"
        text category "Optional grouping"
        integer default_duration_minutes "Optional"
        text notes "Optional"
        timestamptz archived_at "Soft archive"
        timestamptz created_at
        timestamptz updated_at
    }

    upcoming_events {
        uuid id PK
        text title
        date event_date "Strictly single NZ calendar date"
        time start_time "Optional NZ local time"
        text kind "draining | restorative | neutral (expected outcome, default draining)"
        uuid activity_template_id FK "Nullable"
        text status "upcoming | converted | completed_without_log | cancelled"
        text notes "Optional"
        timestamptz created_at
        timestamptz updated_at
    }

    activity_logs {
        uuid id PK
        text status "in_progress | completed (at most 1 in_progress)"
        date activity_date "NZ calendar date (Pacific/Auckland)"
        timestamptz started_at "Required when in_progress; optional same-day when completed"
        timestamptz ended_at "NULL when in_progress; optional same-day >= started_at"
        boolean times_are_estimated "True if start/end times are rough estimates (Phase 1.6)"
        text time_of_day "Optional: morning | afternoon | evening | night"
        uuid activity_template_id FK "Nullable (NULL for ad-hoc)"
        text activity_name "Snapshot or ad-hoc title"
        text kind "draining | restorative | neutral (expected outcome)"
        text category "Optional snapshot or ad-hoc grouping"
        uuid start_fatigue_entry_id FK "Optional link to fatigue_entries (ON DELETE SET NULL)"
        uuid end_fatigue_entry_id FK "Mandatory on new completed logs (ON DELETE RESTRICT); NULL when in_progress"
        integer duration_minutes "Auto-computed from ended_at - started_at when both set (>0); NULL otherwise"
        text notes "Optional"
        uuid source_event_id FK "Nullable, unique when set"
        timestamptz created_at
        timestamptz updated_at
    }

    daily_factor_templates {
        uuid id PK
        text name "Unique among active factor templates"
        text category "Optional grouping (Health, Stress, etc.)"
        text notes "Optional"
        timestamptz archived_at "Soft archive"
        timestamptz created_at
        timestamptz updated_at
    }

    daily_context_entries {
        uuid id PK
        date entry_date "Strictly single NZ calendar date"
        uuid factor_template_id FK "Nullable (NULL for ad-hoc)"
        text label "Snapshot of factor name or ad-hoc title"
        text notes "Optional (no rating/severity)"
        timestamptz created_at
        timestamptz updated_at
    }

    activity_templates ||--o{ activity_logs : "prefills / groups"
    activity_templates ||--o{ upcoming_events : "optional template"
    upcoming_events |o--o| activity_logs : "converts into"
    fatigue_entries |o--o{ activity_logs : "optional start check-in"
    fatigue_entries ||--o{ activity_logs : "mandatory end check-in"
    daily_factor_templates ||--o{ daily_context_entries : "prefills / groups"
```

---

## 3. Core Tables

### 3.1 `user_settings` (Singleton)
Stores personal configuration. During MVP and Print Export (Phases 0–4), `user_settings` stores only `theme`. Analytical crash-detection preference columns (e.g., `crash_fatigue_threshold`, `crash_spike_delta`, `baseline_window_days`) are intentionally **deferred to Phase 5** and will be added via a Phase 5 Drizzle migration once analytical formulas are finalized against real data.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `SMALLINT` | `PRIMARY KEY DEFAULT 1 CHECK (id = 1)` | Enforces single-row personal settings table. |
| `theme` | `TEXT` | `NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark'))` | UI theme preference (calm light mode default, optional dark mode). |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Last modified timestamp (maintained by `set_updated_at()` trigger). |

*(Note: Per NFR-12, timezone `Pacific/Auckland` and locale `en-NZ` are fixed application-wide constants rather than mutable user settings.)*

---

### 3.2 `fatigue_entries`
Stores individual fatigue check-ins (multiple entries per day supported).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Stable identifier. |
| `entry_date` | `DATE` | `NOT NULL` | **Source of truth** New Zealand (`Pacific/Auckland`) calendar date for daily rollups, timeline placement, and analytics. |
| `recorded_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | **Immutable audit timestamp** recording when the check-in was entered. Intentionally preserved unaltered even when `entry_date` or `occurred_at` is retroactive or later edited (see [ADR-002](adrs/002-postgres-drizzle-and-sql-views.md)). |
| `occurred_at` | `TIMESTAMPTZ` | `NULL` | *(Migration `0005`)* Editable **domain timestamp** for when the fatigue occurred on `entry_date` in `Pacific/Auckland`. Defaulted from `started_at`/`ended_at` for inline activity check-ins, `now()` for live same-bucket standalone check-ins, and `NULL` for date + `time_of_day`-bucket-only retroactive entries. |
| `time_of_day` | `TEXT` | `NOT NULL CHECK (IN ('morning','afternoon','evening','night'))` | Auto-derived from `occurred_at` (or current `Pacific/Auckland` wall-clock time on live entries); manually selectable/overridable. |
| `fatigue_level` | `SMALLINT` | `NOT NULL CHECK (BETWEEN 1 AND 10)` | `1` = fresh/minimal fatigue, `10` = severe exhaustion. |
| `is_crash_flare` | `BOOLEAN` | `NOT NULL DEFAULT false` | Explicit user toggle for a crash / PEM flare. |
| `notes` | `TEXT` | `NULL` | Optional qualitative context. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record modification timestamp (maintained by `set_updated_at()` trigger). |

**Time-of-Day Auto-Tagging Convention (`Pacific/Auckland` Wall-Clock Time, DST-Aware):**
- `morning`: `05:00 – 11:59`
- `afternoon`: `12:00 – 16:59`
- `evening`: `17:00 – 20:59`
- `night`: `21:00 – 04:59`

**Indexes:**
- `idx_fatigue_entries_date_occurred ON fatigue_entries (entry_date DESC, occurred_at DESC NULLS LAST, recorded_at DESC)`
- `idx_fatigue_entries_crash ON fatigue_entries (entry_date) WHERE is_crash_flare = true`

---

### 3.3 `activity_templates` (Reusable Activity Library)
Stores known activities with their expected outcome (`draining` | `restorative` | `neutral`) for fast, consistent logging.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Stable identifier. |
| `name` | `TEXT` | `NOT NULL CHECK (length(trim(name)) > 0)` | Activity display name (e.g., "Grocery shopping", "30-min rest", "Light reading"). |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('draining', 'restorative', 'neutral'))` | Expected outcome rather than measured result ([ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md)). |
| `category` | `TEXT` | `NULL` | Optional label (e.g., `Physical`, `Cognitive`, `Social`, `Errands`, `Rest`). |
| `default_duration_minutes` | `INTEGER` | `NULL CHECK (default_duration_minutes > 0)` | Optional typical duration. |
| `notes` | `TEXT` | `NULL` | Optional template notes. |
| `archived_at` | `TIMESTAMPTZ` | `NULL` | Non-null hides from quick-pick lists while preserving history. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record modification timestamp. |

**Indexes:**
- `uq_activity_templates_active_name ON activity_templates (lower(trim(name)), kind) WHERE archived_at IS NULL` (enforces trimmed, case-insensitive `name + kind` uniqueness among active templates; restoring an archived template whose normalized `(name, kind)` conflicts with an active one returns `409 Conflict`)
- `idx_activity_templates_kind_active ON activity_templates (kind) WHERE archived_at IS NULL`

---

### 3.4 `upcoming_events`
Stores strictly **single-day** future events with expected outcome (`kind`) and supports post-event conversion into strictly single-day activity logs. Neither upcoming events nor logged activities may cross midnight; any event or activity crossing a calendar day / sleep boundary is represented as separate single-day rows.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Stable identifier. |
| `title` | `TEXT` | `NOT NULL CHECK (length(trim(title)) > 0)` | Event title (e.g., "Dentist appointment", "Family dinner"). |
| `event_date` | `DATE` | `NOT NULL` | Strictly single New Zealand (`Pacific/Auckland`) calendar date. |
| `start_time` | `TIME` | `NULL` | Optional New Zealand (`Pacific/Auckland`) local start time. |
| `kind` | `TEXT` | `NOT NULL DEFAULT 'draining' CHECK (kind IN ('draining', 'restorative', 'neutral'))` | Expected outcome (defaults to `draining`; prefilled from linked template when set). |
| `activity_template_id` | `UUID` | `NULL REFERENCES activity_templates(id) ON DELETE SET NULL` | Optional link to a reusable template. |
| `status` | `TEXT` | `NOT NULL DEFAULT 'upcoming' CHECK (IN ('upcoming','converted','completed_without_log','cancelled'))` | Lifecycle status. |
| `notes` | `TEXT` | `NULL` | Optional preparation or pacing notes. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record modification timestamp. |

**Indexes:**
- `idx_upcoming_events_status_date ON upcoming_events (status, event_date ASC)`

---

### 3.5 `activity_logs`
Stores actual activities performed on a given day (tagged with expected outcome `kind` and linked to optional starting and mandatory ending `fatigue_entries`), including at most one currently `in_progress` activity started now to be finished later.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Stable identifier. |
| `status` | `TEXT` | `NOT NULL DEFAULT 'completed' CHECK (status IN ('in_progress', 'completed'))` | Lifecycle status (`in_progress` while running; `completed` once finished or logged directly). |
| `activity_date` | `DATE` | `NOT NULL` | Strictly single New Zealand (`Pacific/Auckland`) calendar date when the activity took place (derived from `started_at` when started in progress; activities crossing midnight are not supported per FR-3 & FR-4). |
| `started_at` | `TIMESTAMPTZ` | `NULL` | Start timestamp on `activity_date` (required when `status = 'in_progress'`; optional for fast date-only completed logging; editable on finish/edit). |
| `ended_at` | `TIMESTAMPTZ` | `NULL` | Finish timestamp on `activity_date` (`NULL` while `in_progress`; defaults to `now()` on finish and editable; must satisfy `ended_at >= started_at` and fall on the same `Pacific/Auckland` calendar date as `activity_date`). |
| `times_are_estimated` | `BOOLEAN` | `NOT NULL DEFAULT false` | *(Added in Phase 1.6)* Marks `started_at`/`ended_at` as approximate estimates rather than exact recorded times; enforced `false` whenever `started_at IS NULL` via `chk_activity_logs_estimated_times`. |
| `time_of_day` | `TEXT` | `NULL CHECK (time_of_day IS NULL OR time_of_day IN ('morning','afternoon','evening','night'))` | Optional time-of-day bucket (auto-derived from `started_at` in `Pacific/Auckland` when available, overridable). |
| `activity_template_id` | `UUID` | `NULL REFERENCES activity_templates(id) ON DELETE SET NULL` | Null for one-off ad-hoc entries (and cleared to `NULL` if the user overrides `kind` away from the template's expected outcome). |
| `activity_name` | `TEXT` | `NOT NULL CHECK (length(trim(activity_name)) > 0)` | Copied from template or typed ad-hoc. |
| `kind` | `TEXT` | `NOT NULL CHECK (kind IN ('draining', 'restorative', 'neutral'))` | Expected outcome (`draining`, `restorative`, or `neutral`) — used to surface discrepancies against observed fatigue shifts. |
| `category` | `TEXT` | `NULL` | Optional grouping snapshot (e.g., `Physical`, `Cognitive`, `Social`, `Errands`, `Rest`); prefilled from `activity_templates.category` when set, editable or entered on ad-hoc entries. |
| `start_fatigue_entry_id` | `UUID` | `NULL REFERENCES fatigue_entries(id) ON DELETE SET NULL` | Optional starting fatigue check-in (omittable to avoid back-to-back double check-ins; may be created inline or attached to an existing check-in, including a prior activity's ending check-in). Deleting the referenced check-in cleanly unlinks it. |
| `end_fatigue_entry_id` | `UUID` | `NULL REFERENCES fatigue_entries(id) ON DELETE RESTRICT` | Mandatory ending fatigue check-in for all completed activities (`NULL` while `in_progress`; enforced `NOT NULL` for `status = 'completed'` by `chk_activity_logs_status_fields` as of Stage 2 migration `0003`). `ON DELETE RESTRICT` prevents deleting a check-in while it serves as an activity's ending check-in. |
| `duration_minutes` | `INTEGER` | `NULL CHECK (duration_minutes IS NULL OR duration_minutes > 0)` | Derived duration in minutes (`NULL` while `in_progress` or when start/end timestamps are not both present). As of Phase 1.6, manual duration input is removed from all activity forms: `duration_minutes` is always auto-calculated as `GREATEST(1, ROUND((ended_at - started_at) / 60s))` whenever both `started_at` and `ended_at` are supplied. |
| `notes` | `TEXT` | `NULL` | Optional context notes. |
| `source_event_id` | `UUID` | `NULL REFERENCES upcoming_events(id) ON DELETE SET NULL` | Set when converted from an upcoming event (completed rows only). |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record modification timestamp. |

**Table-Level Check Constraints (Hardened in Phase 1.5 Stage 2 per [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md)):**
- `chk_activity_logs_status_fields` — **Active (Stage 2, migration `0003`):**
  ```sql
  CHECK (
    (status = 'completed' AND end_fatigue_entry_id IS NOT NULL)
    OR
    (status = 'in_progress' AND end_fatigue_entry_id IS NULL AND started_at IS NOT NULL AND ended_at IS NULL AND duration_minutes IS NULL AND source_event_id IS NULL)
  )
  ```
  *(Historical note: Stage 1 migration `0002` temporarily allowed `status = 'completed'` with `end_fatigue_entry_id IS NULL` while legacy Phase 1 rows were backfilled prior to `0003`.)*
- `chk_activity_logs_distinct_fatigue_entries`:
  ```sql
  CHECK (start_fatigue_entry_id IS NULL OR end_fatigue_entry_id IS NULL OR start_fatigue_entry_id <> end_fatigue_entry_id)
  ```
- `chk_activity_logs_time_order`:
  ```sql
  CHECK (ended_at IS NULL OR (started_at IS NOT NULL AND ended_at >= started_at))
  ```
- `chk_activity_logs_estimated_times` *(Phase 1.6)*:
  ```sql
  CHECK (NOT times_are_estimated OR started_at IS NOT NULL)
  ```

**Indexes:**
- `uq_activity_logs_single_in_progress ON activity_logs ((1)) WHERE status = 'in_progress'` (enforces at most one in-progress activity at any time at the database level)
- `idx_activity_logs_date_kind ON activity_logs (activity_date DESC, kind) WHERE status = 'completed'`
- `idx_activity_logs_template_date ON activity_logs (activity_template_id, activity_date DESC) WHERE activity_template_id IS NOT NULL AND status = 'completed'`
- `idx_activity_logs_start_fatigue ON activity_logs (start_fatigue_entry_id) WHERE start_fatigue_entry_id IS NOT NULL`
- `idx_activity_logs_end_fatigue ON activity_logs (end_fatigue_entry_id) WHERE end_fatigue_entry_id IS NOT NULL`
- `uq_activity_logs_source_event ON activity_logs (source_event_id) WHERE source_event_id IS NOT NULL` (prevents converting the same event twice)

---

### 3.6 `daily_factor_templates` (Reusable Daily Factor Library)
Stores reusable non-activity daily factor labels (e.g., `"Illness"`, `"High stress"`, `"Migraine"`, `"Medication change"`) for fast, consistent day-level context logging (FR-8).

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Stable identifier. |
| `name` | `TEXT` | `NOT NULL CHECK (length(trim(name)) > 0)` | Factor display label (e.g., `"Illness"`, `"High stress"`). |
| `category` | `TEXT` | `NULL` | Optional grouping (e.g., `Health`, `Stress`, `Environment`, `Other`). |
| `notes` | `TEXT` | `NULL` | Optional template description. |
| `archived_at` | `TIMESTAMPTZ` | `NULL` | Non-null hides from quick-pick lists while preserving history. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record modification timestamp. |

**Indexes:**
- `uq_daily_factor_templates_active_name ON daily_factor_templates (lower(trim(name))) WHERE archived_at IS NULL` (prevents accidental duplicate active factor names, including whitespace variants; restoring a colliding archived template returns `409 Conflict`)

---

### 3.7 `daily_context_entries` (Day-Level Non-Activity Context)
Stores strictly **single-day** non-activity context notes/factors attached to a specific New Zealand calendar date (FR-8). Multiple entries can be logged on the same day; no severity/intensity rating or time-of-day field is stored.

| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `id` | `UUID` | `PRIMARY KEY DEFAULT gen_random_uuid()` | Stable identifier. |
| `entry_date` | `DATE` | `NOT NULL` | Strictly single New Zealand (`Pacific/Auckland`) calendar date. |
| `factor_template_id` | `UUID` | `NULL REFERENCES daily_factor_templates(id) ON DELETE SET NULL` | Null for one-off ad-hoc entries. |
| `label` | `TEXT` | `NOT NULL CHECK (length(trim(label)) > 0)` | Copied from `daily_factor_templates.name` or typed ad-hoc. |
| `notes` | `TEXT` | `NULL` | Optional qualitative context. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT now()` | Record modification timestamp. |

**Indexes & Duplicate Policy:**
- `idx_daily_context_entries_date ON daily_context_entries (entry_date DESC, created_at DESC)`
- `idx_daily_context_entries_template_date ON daily_context_entries (factor_template_id, entry_date DESC) WHERE factor_template_id IS NOT NULL`
- Manual logging permits multiple entries per day (including multiple notes under the same factor if desired), while the `copy-from-previous-day` shortcut deduplicates against existing entries on `targetDate` by matching `factor_template_id` **or** `lower(trim(label))`.

---

## 4. SQL Views (MVP Timeline + Post-MVP Analytics)

SQL views are managed via an idempotent startup SQL file (`apps/api/src/db/views.sql`). Before running pending Drizzle table migrations, `apps/api/src/db/migrate.ts` drops managed views (`DROP VIEW IF EXISTS ... CASCADE`) so PostgreSQL never blocks `ALTER TABLE` migrations on view dependencies, then immediately executes `views.sql` after migrations to recreate all views in dependency order and reapply `SELECT` grants for `fatigue_readonly` in one transaction.

### 4.1 MVP View (Phase 3): `v_unified_timeline`
A clean union view combining:
- `fatigue_entries` (anchored to `entry_date` as source of truth),
- **completed** `activity_logs` (`WHERE status = 'completed'`),
- **active upcoming** single-day `upcoming_events` (`WHERE status = 'upcoming'` — explicitly excluding `converted`, `cancelled`, and `completed_without_log` events so converted events never appear twice and cancelled/dismissed items do not clutter the timeline), and
- day-level `daily_context_entries`.

Standardized columns:
- `item_type` (`'fatigue'` | `'activity'` | `'event'` | `'daily_context'`)
- `item_id` (`UUID`)
- `item_date` (`DATE` — `entry_date` for check-ins and daily context, `activity_date` for activities, `event_date` for events)
- `item_time` (`TIMESTAMPTZ`, nullable):
  - For `fatigue_entries`: `occurred_at` (nullable same-day domain timestamp — naturally `NULL` for date + `time_of_day`-bucket-only retroactive check-ins, never misrepresenting `recorded_at`)
  - For `activity_logs`: `started_at`
  - For `upcoming_events`: `(event_date + start_time) AT TIME ZONE 'Pacific/Auckland'` when `start_time IS NOT NULL`, else `NULL`
  - For `daily_context_entries`: `NULL` (day-level)
- `time_of_day` (`TEXT`, nullable — populated for `fatigue_entries` and `activity_logs`, `NULL` for `event` and `daily_context`; used for intra-day ordering when `item_time IS NULL`)
- `recorded_at` (`TIMESTAMPTZ` — audit timestamp: `fatigue_entries.recorded_at` for check-ins, `created_at` for other item types; available for audit surfacing or secondary tie-breaking)
- `title`, `fatigue_level` (`fatigue_entries.fatigue_level` for check-ins, `NULL` for other item types), `start_fatigue_level` / `end_fatigue_level` (joined from linked `fatigue_entries` for completed activities, `NULL` for other item types), `start_fatigue_entry_id` / `end_fatigue_entry_id` (for completed activities), `times_are_estimated` (`activity_logs.times_are_estimated` for activities, `false` for other item types), `expected_outcome` (`kind` — `'draining' | 'restorative' | 'neutral'` for activities and upcoming events, `NULL` for check-ins and daily context), `category` (`activity_logs.category` for activities, `NULL` for other item types), `is_crash_flare` (`false` for `daily_context` and `event`), `notes`.

### 4.2 Post-MVP Analytical Views *(Deferred to Phase 5)*
> **Deferred Design Notice:** Per product scope, automated statistical analysis is **not part of the MVP**. The views below represent a provisional blueprint; exact formulas and grouping rules will be finalized in a dedicated design pass before Phase 5 once real-world data has been collected and reviewed via Phase 4's Printable A4 PDF Export.

- **`v_daily_fatigue_summary` *(provisional)*:** Aggregates multiple check-ins per `entry_date` (`checkin_count`, `avg_fatigue`, `max_fatigue`, `min_fatigue`, time-of-day averages, `has_manual_crash`) — naturally including both standalone check-ins and activity-linked check-ins since both live in `fatigue_entries`.
- **`v_daily_context_summary` *(provisional)*:** Aggregates `daily_context_entries` per `entry_date` (distinct factor labels, template IDs, entry count) so trend charts can annotate affected days and lag queries can filter out confounding days (e.g., illness).
- **`v_daily_with_crash_flags` *(provisional)*:** Builds on `v_daily_fatigue_summary` (joined with `v_daily_context_summary`) to compute rolling baselines, crash flags (`is_manual_crash`, `is_threshold_crash`, `is_spike_crash`, `is_crash_day`), and daily context labels. *To finalize before Phase 5:* calendar-day vs. logged-day baseline window semantics and apples-to-apples spike comparison (`avg` vs. rolling `avg`, `max` vs. rolling `max`).
- **`v_daily_activity_summary` *(provisional)*:** Aggregates daily completed activity counts by expected outcome (`draining`, `restorative`, `neutral`), total minutes, and immediate observed fatigue shifts (`end_fatigue - start_fatigue` where both check-ins are linked, `WHERE status = 'completed'`).
- **`v_activity_lag_window` *(provisional)*:** Pairs completed activities on date `D` (including expected outcome `kind`, optional immediate shift `end_fatigue - start_fatigue`, and ending fatigue level) with fatigue outcomes and daily context flags on `D`, `D+1`, `D+2`, and `D+3`, enabling both lag correlation and expectation-vs-reality discrepancy discovery. *To finalize before Phase 5:* canonical grouping across template renames (`activity_template_id` vs. ad-hoc name), same-day duplicate activity deduplication to distinct activity-days, restorative effectiveness metrics (`D+1 − D+0` vs. non-activity baseline), and exact confounder-exclusion semantics when filtering out flagged daily factors (activity day `D` vs. full `D..D+3` window).

---

## 5. Database Roles & Permissions

To support safe AI accessibility (NFR-9), PostgreSQL defines two roles (provisioned by `infra/postgres/init/01-create-readonly-role.sh` using environment variables):

| Role | Privileges | Consumer |
|---|---|---|
| `fatigue_app` (`POSTGRES_USER`) | Full CRUD on application tables, migration privileges during startup (local-only container superuser per ADR-003) | Fastify API container (`apps/api`) |
| `fatigue_readonly` | `CONNECT`, `USAGE` on `public`, `SELECT` on all tables and views (via `ALTER DEFAULT PRIVILEGES FOR ROLE fatigue_app IN SCHEMA public GRANT SELECT ON TABLES TO fatigue_readonly` plus explicit re-grants in `views.sql`); **no `INSERT`, `UPDATE`, `DELETE`, or DDL** | Google Antigravity ad-hoc analysis (`psql`) & backup/inspection scripts |
