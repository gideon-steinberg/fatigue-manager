# Fatigue Manager — API Contract & AI Accessibility

> **Status:** Updated Architecture Baseline (Phase 1.6 Complete — Auto-Calculated Duration, Estimated Times & Chronological Data Checker Implemented; see [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md))  
> **API Style:** RESTful JSON over HTTP (`/api/v1`) with OpenAPI 3.1 auto-generation  
> **AI Access:** 3-layer design tailored for ad-hoc analysis in Google Antigravity

---

## 1. REST API Conventions

- **Base URL (via Web Nginx proxy):** `http://127.0.0.1:8080/api/v1`
- **Content Type:** `application/json` (except CSV exports which return `text/csv; charset=utf-8` and Phase 4 A4 PDF exports which return `application/pdf`)
- **Naming Convention:** `camelCase` in JSON payloads (mapped to `snake_case` PostgreSQL columns inside Drizzle)
- **Timezone & Locale (Fixed per NFR-12):**
  - **Timezone:** Exclusively `Pacific/Auckland` (automatically handling NZST `UTC+12` and NZDT `UTC+13` daylight saving transitions via IANA timezone rules). All "today" evaluations, calendar-date derivations, and time-of-day buckets use `Pacific/Auckland`.
  - **Locale:** Human-facing UI formatting uses New Zealand locale (`en-NZ`, day-first dates, never `en-US`). Machine-readable API and export payloads use ISO-8601 below.
- **Date & Time Wire Formats:**
  - Calendar dates: ISO-8601 `YYYY-MM-DD` representing New Zealand (`Pacific/Auckland`) calendar dates (e.g., `2026-12-30`)
  - Timestamps: ISO-8601 UTC `YYYY-MM-DDTHH:mm:ss.sssZ` (exact instant; converted via `Pacific/Auckland` for local display and date/time-of-day bucketing)
  - Local clock times: `HH:mm` (24-hour `Pacific/Auckland` wall-clock time)
- **Authentication:** None (strictly local `127.0.0.1` binding; see [ADR-003](adrs/003-local-only-docker-no-auth.md))
- **Standard Error Envelope:**
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "fatigueLevel must be an integer between 1 and 10",
      "details": [
        { "path": "fatigueLevel", "message": "Number must be less than or equal to 10" }
      ]
    }
  }
  ```

---

## 2. Endpoint Reference

### 2.1 System & Discovery
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Liveness & PostgreSQL connectivity check (`{ status: "ok", db: "connected" }`). |
| `GET` | `/api/v1/openapi.json` | Machine-readable OpenAPI 3.1 specification auto-generated from Zod route schemas. |
| `GET` | `/api/docs` | Optional interactive Swagger UI for inspecting endpoints locally. |

### 2.2 User Settings
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/settings` | Fetch singleton settings (`theme` in MVP; analytical threshold fields such as `crashFatigueThreshold`, `crashSpikeDelta`, and `baselineWindowDays` are deferred and added via a Phase 5 migration once formulas are finalized). Timezone (`Pacific/Auckland`) and locale (`en-NZ`) are fixed application constants, not mutable settings. |
| `PATCH` | `/api/v1/settings` | Update mutable settings fields (`theme` in MVP; analytical threshold fields added in Phase 5). |

### 2.3 Fatigue Check-Ins
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/fatigue-entries` | List check-ins (default sort: `entry_date DESC, occurred_at DESC NULLS LAST, recorded_at DESC`). Query params: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `crashOnly` (`boolean`). Each entry includes `occurredAt` (`ISO-8601 \| null`), immutable `recordedAt`, and `linkedActivities: Array<{ activityLogId, activityName, role: 'start' \| 'end' }>` so Today, Timeline, and existing-check-in pickers can show linked activity context without extra round-trips. |
| `POST` | `/api/v1/fatigue-entries` | Create a new standalone check-in (`fatigueLevel` 1–10, optional `entryDate` defaulting to `occurredAt`'s NZ date or today in `Pacific/Auckland`, optional `occurredAt` [`ISO-8601 \| null`] validated to fall on `entryDate` in `Pacific/Auckland` when non-null — defaulting to `now()` for live same-day/same-bucket entries and `null` for prior-day or earlier-bucket retroactive entries when omitted, optional `timeOfDay` defaulting from `occurredAt` or current `Pacific/Auckland` wall-clock time, `isCrashFlare?`, `notes?`). `recordedAt` is stamped as an immutable audit timestamp recording when the entry was logged (see [ADR-002](adrs/002-postgres-drizzle-and-sql-views.md)). |
| `PATCH` | `/api/v1/fatigue-entries/:id` | Edit an existing check-in (`entryDate`, `occurredAt` [`ISO-8601 \| null`], `timeOfDay`, `fatigueLevel`, `isCrashFlare`, `notes`; preserves the `recordedAt` audit timestamp unaltered). Validates that non-null `occurredAt` falls on the effective `entryDate` in `Pacific/Auckland` (returning `400 VALIDATION_ERROR` otherwise), and clears a stale `occurredAt` to `null` if `entryDate` changes without an explicit `occurredAt`. Changes immediately reflect on any activities linked to this check-in. |
| `DELETE` | `/api/v1/fatigue-entries/:id` | Delete a check-in. Returns `409 Conflict` (`FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END`, including the linked activity name(s) and ID(s)) if the check-in is currently referenced as any activity's mandatory `end_fatigue_entry_id`. If referenced only as an optional `start_fatigue_entry_id`, deletion succeeds and cleanly unlinks `start_fatigue_entry_id` (`ON DELETE SET NULL`). |

### 2.4 Reusable Activity Library (`activity_templates`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/activity-templates` | List templates (default sort: `lower(name) ASC`). Query params: `kind` (`draining` \| `restorative` \| `neutral`), `includeArchived` (`boolean`, default `false`). |
| `POST` | `/api/v1/activity-templates` | Create an activity template (`name` trimmed, `kind` expected outcome `draining` \| `restorative` \| `neutral`, `category?`, `defaultDurationMinutes?`, `notes?`). Returns `409 Conflict` if an active template with the same normalized `(lower(trim(name)), kind)` already exists. |
| `PATCH` | `/api/v1/activity-templates/:id` | Update template fields (does not alter historical `activity_logs` snapshots). Returns `409 Conflict` if renaming/changing `kind` collides with an existing active template's `(lower(trim(name)), kind)`. |
| `POST` | `/api/v1/activity-templates/:id/archive` | Soft-archive template (`archived_at = now()`). |
| `POST` | `/api/v1/activity-templates/:id/restore` | Unarchive template (`archived_at = NULL`). Returns `409 Conflict` if an active template with the same normalized `(lower(trim(name)), kind)` already exists. |

### 2.5 Daily Activity Logs (`activity_logs`)

**Shared Check-In Input Shape (`ActivityCheckInInput`):** Wherever an activity endpoint accepts a starting (`startFatigueCheckIn`, optional) or ending (`endFatigueCheckIn`, mandatory on newly completed activities) fatigue check-in, callers pass a discriminated union:
- **Create a new check-in inline:** `{ mode: "new", fatigueLevel: 1..10, isCrashFlare?: boolean, occurredAt?: ISO-8601 | null, timeOfDay?: TimeOfDay, notes?: string | null }` — atomically inserted into `fatigue_entries` inside the same database transaction (inheriting `activity_date`, defaulting `occurredAt` from the activity's `startedAt` for start check-ins or `endedAt ?? startedAt` for end check-ins — or `now()` only for live same-day/same-bucket untimed activities and `null` otherwise — and deriving `timeOfDay` from `occurredAt` / activity timestamps in `Pacific/Auckland` when omitted).
- **Attach an existing check-in:** `{ mode: "existing", fatigueEntryId: UUID }` — validates the referenced `fatigue_entries` row exists (returning `404` if missing) and links it directly without creating a duplicate check-in. Shared check-ins across back-to-back activities are allowed; linking the exact same check-in ID to both start and end on a single activity is rejected with `400 VALIDATION_ERROR`.

Each serialized `ActivityLog` includes `startFatigueEntryId`, `endFatigueEntryId`, `timesAreEstimated` *(Phase 1.6)*, and hydrated `startFatigueEntry` / `endFatigueEntry` summary objects (`{ id, entryDate, recordedAt, occurredAt, timeOfDay, fatigueLevel, isCrashFlare, notes } | null`). Create/start/finish/convert responses also return `createdFatigueEntryIds: string[]` (strictly the IDs of *newly created* `fatigue_entries` rows from that call, never pre-existing attached IDs) so the UI's 1-click Undo toast can cleanly revert brand-new check-ins alongside the activity.

**Single-Day Bounds, Auto-Calculated Duration & Estimated Times *(Phase 1.6)*:**
- Activities crossing midnight are **not supported** (FR-3 & FR-4): whenever `startedAt` and/or `endedAt` are supplied on completed activity creates, finishes, edits, or event conversions, both must fall on `activityDate` in `Pacific/Auckland` (`endedAt >= startedAt`), returning `400 VALIDATION_ERROR` otherwise.
- `durationMinutes` is strictly **auto-calculated** from `endedAt - startedAt` (`Math.max(1, Math.round((endedAt - startedAt) / 60000))`) whenever both timestamps are provided, and `null` otherwise (manual duration entry is removed from all activity forms).
- `timesAreEstimated` (`boolean`, default `false`) may be set wherever start/end times are supplied or edited and is rejected (`400 VALIDATION_ERROR`) if `true` without `startedAt`.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/activity-logs` | List logged activities (default sort: `activity_date DESC, started_at DESC NULLS LAST, created_at DESC`). Query params: `from`, `to`, `kind` (`draining` \| `restorative` \| `neutral`), `category`, `templateId`, `status` (`completed` \| `in_progress` \| `all`, default `completed`). |
| `GET` | `/api/v1/activity-logs/in-progress` | Return the single currently in-progress activity (`{ activity: ActivityLog \| null }`, always `200 OK` so an empty state never triggers a `404`). |
| `POST` | `/api/v1/activity-logs` | Atomically log a **completed** activity directly in one step: accepts either `activityTemplateId` (prefilling `category` and expected outcome `kind` when omitted; overriding `kind` away from the template's expected outcome clears `activity_template_id` to `NULL`) or ad-hoc `activityName` + `kind` (`draining` \| `restorative` \| `neutral`), plus **optional** `startFatigueCheckIn` (`ActivityCheckInInput`), **mandatory** `endFatigueCheckIn` (`ActivityCheckInInput`), and optional `activityDate`, `category`, same-day `startedAt` / `endedAt` (auto-calculating `durationMinutes`), `timesAreEstimated` *(Phase 1.6)*, `timeOfDay`, and `notes`. Rejects `endedAt` without `startedAt`, `endedAt < startedAt`, midnight-crossing timestamps outside `activityDate`, `timesAreEstimated: true` without `startedAt`, or identical start/end check-in IDs. Returns `{ activity, createdFatigueEntryIds }`. |
| `POST` | `/api/v1/activity-logs/start` | Atomically start a new **in-progress** activity (`activityTemplateId` or `activityName` + `kind`, optional `category` prefilled from the template when omitted, optional `startedAt` defaulting to current `Pacific/Auckland` time, optional `timesAreEstimated` *(Phase 1.6)*, optional `startFatigueCheckIn` [`ActivityCheckInInput`], optional `notes`; no ending check-in yet; overriding `kind` away from a template's expected outcome clears `activity_template_id`). Returns `201 Created` with `{ activity, createdFatigueEntryIds }` (`status: "in_progress"`), or `409 Conflict` (`ACTIVE_ACTIVITY_EXISTS`, returning the active activity summary) if another activity is already in progress. |
| `POST` | `/api/v1/activity-logs/:id/finish` | Atomically finish an in-progress activity: **requires** `endFatigueCheckIn` (`ActivityCheckInInput`), optionally accepts `startFatigueCheckIn` (`ActivityCheckInInput \| null` to add, replace, or clear the starting check-in at finish time), optional `endedAt` (defaults to current `Pacific/Auckland` time; must be `>= startedAt` and on the same `Pacific/Auckland` calendar date as `activityDate`), optional `startedAt` adjustment, optional `timesAreEstimated` *(Phase 1.6)*, optional `activityDate` / `timeOfDay` overrides, and optional `category` / `notes`. Always auto-calculates `durationMinutes` from `endedAt - startedAt`. Transitions `status` to `"completed"` and returns `{ activity, createdFatigueEntryIds }`. |
| `PATCH` | `/api/v1/activity-logs/:id` | Update a logged activity. On completed logs: `activityDate`, `activityName`, `kind` (clearing `activity_template_id` if flipped away from the linked template's expected outcome), `category`, `startFatigueCheckIn` (`ActivityCheckInInput \| null`), `endFatigueCheckIn` (`ActivityCheckInInput` — cannot be cleared to `null` on a completed log), same-day `startedAt` / `endedAt` (automatically recomputing `durationMinutes` or clearing it to `null` if times are cleared), `timesAreEstimated` *(Phase 1.6)*, `timeOfDay`, `notes`. On in-progress logs: `startedAt` (auto-syncs `activityDate` and `timeOfDay` unless explicitly overridden), `timesAreEstimated` *(Phase 1.6)*, `startFatigueCheckIn` (`ActivityCheckInInput \| null`), `category`, `notes`, `activityName`, `kind`. |
| `DELETE` | `/api/v1/activity-logs/:id` | Delete a completed activity log **or** discard an in-progress activity cleanly. **Preserves** any linked `start_fatigue_entry_id` and `end_fatigue_entry_id` rows in `fatigue_entries` as standalone check-ins. *(For 1-click Undo immediately after logging, the UI deletes the activity first and then calls `DELETE /api/v1/fatigue-entries/:id` only for IDs in `createdFatigueEntryIds`.)* |

### 2.5a Chronological Data Checker *(Phase 1.6)*
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/data-checks/chronology` | Query params: optional `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`). Scans completed activities and fatigue check-ins and returns structured chronological anomaly items (each carrying issue type, human-readable explanation, date, `timesAreEstimated` flag where applicable, and hydrated activity/check-in IDs/summaries so `/data-check` can launch inline edit modals directly). Evaluates check-in `occurredAt` (not audit `recordedAt`) to detect out-of-order linked start/end fatigue check-ins (start after end, linked check-in date/time-of-day/`occurredAt` disagreeing with activity date or start/end times), overlapping completed activities on the same day, and internal date/time-of-day/midnight-crossing mismatches (including `fatigue_timestamp_date_mismatch`). |

### 2.6 Reusable Daily Factor Library (`daily_factor_templates`) & Daily Context Entries (`daily_context_entries`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/daily-factor-templates` | List reusable daily factor labels (default sort: `lower(name) ASC`). Query params: `includeArchived` (`boolean`, default `false`). |
| `POST` | `/api/v1/daily-factor-templates` | Create a reusable daily factor (`name` trimmed, `category?`, `notes?`). Returns `409 Conflict` if an active factor with the same normalized `lower(trim(name))` already exists. |
| `PATCH` | `/api/v1/daily-factor-templates/:id` | Update factor template fields (does not alter historical `daily_context_entries` snapshots). Returns `409 Conflict` on active `lower(trim(name))` collision. |
| `POST` | `/api/v1/daily-factor-templates/:id/archive` | Soft-archive factor template (`archived_at = now()`). |
| `POST` | `/api/v1/daily-factor-templates/:id/restore` | Unarchive factor template (`archived_at = NULL`). Returns `409 Conflict` if an active factor with the same normalized `lower(trim(name))` already exists. |
| `GET` | `/api/v1/daily-context` | List strictly single-day non-activity context entries (default sort: `entry_date DESC, created_at DESC`). Query params: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `factorTemplateId`. |
| `POST` | `/api/v1/daily-context` | Create a daily context entry (`entryDate` defaulting to today in `Pacific/Auckland`, `factorTemplateId?`—auto-populating `label` if omitted—or ad-hoc trimmed `label`, optional `notes`; no severity rating). |
| `POST` | `/api/v1/daily-context/copy-from-previous-day` | Convenience shortcut for multi-day conditions: copies entries from `sourceDate` (defaults to `targetDate - 1 day`) into `targetDate` (defaults to today in `Pacific/Auckland`), skipping any factor already present on `targetDate` matched by `factorTemplateId` **or** `lower(trim(label))` (deduplicating cleanly across both templated and ad-hoc entries). Returns `{ copied: DailyContextEntry[], skippedCount: number }`. |
| `PATCH` | `/api/v1/daily-context/:id` | Edit an existing daily context entry (`entryDate`, `label`, `notes`). |
| `DELETE` | `/api/v1/daily-context/:id` | Delete a daily context entry. |

### 2.7 Upcoming Events (`upcoming_events`, Strictly Single-Day)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/events` | List single-day events (default sort: `event_date ASC, start_time ASC NULLS LAST, created_at ASC`). Query params: `status`, `from`, `to`. |
| `GET` | `/api/v1/events/pending-conversion` | Return events where `status = 'upcoming'` and `event_date < today` (strictly past calendar days evaluated in `Pacific/Auckland`, sorted `event_date ASC, start_time ASC NULLS LAST`) so the UI gently prompts conversion only after an event's day has passed. |
| `POST` | `/api/v1/events` | Create a strictly single-day upcoming event (`title`, `eventDate`, `startTime?`, `kind?` expected outcome defaulting to `'draining'` or linked template's `kind`, `activityTemplateId?`, `notes?`). Multi-day spans are not supported; events crossing a sleep boundary are logged as separate per-day entries. |
| `PATCH` | `/api/v1/events/:id` | Edit event details (including expected outcome `kind`) or change status (`completed_without_log`, `cancelled`). |
| `POST` | `/api/v1/events/:id/convert` | Atomically verifies `status = 'upcoming'` (returning `409 Conflict` if already `converted`, `completed_without_log`, or `cancelled`), creates any inline check-in(s) and a completed `activity_logs` entry (accepting optional `startFatigueCheckIn` and requiring mandatory `endFatigueCheckIn` [`ActivityCheckInInput`], plus optional `kind?`, `category?`—prefilled from the linked template's `category` when omitted—same-day `startedAt?` / `endedAt?` with automatic `durationMinutes` calculation and `timesAreEstimated?`, `timeOfDay?`, `notes?`, `activityDate?`, carrying `upcoming_events.start_time` forward into `startedAt` and `timeOfDay` in `Pacific/Auckland` when not explicitly overridden), sets `upcoming_events.status = 'converted'`, and returns `{ activity, createdFatigueEntryIds }`. |
| `DELETE` | `/api/v1/events/:id` | Delete an event. |

### 2.8 Unified Timeline (MVP) & Pattern Discovery Analytics (Post-MVP — Phase 5)
| Method | Endpoint | Phase | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/timeline` | **MVP (Phase 3)** | Query params: `from`, `to`. Returns day-by-day grouped payload anchored to NZ calendar dates containing day-level `dailyContext` entries, individual fatigue check-ins (using `entry_date` as source of truth, never showing a retroactive `recorded_at` clock time as an `entry_date` wall-clock time, and carrying `linkedActivities` badges), **completed** activity logs (with expected outcome `kind`, `timesAreEstimated`, and hydrated `startFatigueEntry` / `endFatigueEntry` summaries), and **active upcoming** single-day events (`status = 'upcoming'`, excluding converted/cancelled/dismissed events so converted events never appear twice). *(Automated crash flags added in Phase 5 once finalized.)* |
| `GET` | `/api/v1/analytics/trends` | **Post-MVP (Phase 5 — Deferred)** | *Provisional:* Query params: `from` + `to` (taking precedence over `range`), or `range=7d\|30d\|90d` (default `30d`). Includes day-level context factor annotations for highlighting affected days; exact series fields and crash rules finalized before Phase 5 once real-world data and Phase 4 paper printouts are reviewed. |
| `GET` | `/api/v1/analytics/triggers` | **Post-MVP (Phase 5 — Deferred)** | *Provisional:* Query params: `from`, `to`, `minSamples`, `kind` (`all\|draining\|restorative\|neutral`), `excludeFactorTemplateIds` / `excludeFactorLabels` (optional confounder filter, e.g., excluding illness days). Exact lag-correlation formulas, immediate start→end shift & expectation-vs-reality metrics, confounder window semantics, and activity grouping/deduplication finalized before Phase 5 once real-world data and Phase 4 paper printouts are reviewed. |

### 2.9 One-Way Data Export (JSON, CSV & Printable A4 PDF — No Import)
> **Scope Boundary:** Export endpoints are strictly **one-way** for data portability, physical paper review, and ad-hoc AI analysis. In-app JSON or CSV import is explicitly out of scope; PostgreSQL `pg_dump` / `pg_restore` (`scripts/backup-db.ps1` and `scripts/restore-db.ps1`) is the sole supported backup and restore mechanism.

| Method | Endpoint | Phase | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/export/json` | **MVP (Phase 3)** | Full structured one-way JSON snapshot of settings, activity templates, daily factor templates, fatigue entries, activity logs (including `status`, `kind`, `category`, `startFatigueEntryId`, `endFatigueEntryId`, `startedAt`, `endedAt`, `timesAreEstimated`), daily context entries, and events (optional `from`/`to` filter scopes date-bound records while still exporting `settings`, `activityTemplates`, and `dailyFactorTemplates` in full so foreign-key references stay resolvable). Includes schema version & export timestamp metadata. |
| `GET` | `/api/v1/export/csv` | **MVP (Phase 3)** | Query params: `dataset` (`fatigue_entries` \| `activity_logs` \| `daily_context_entries` \| `upcoming_events`, plus `daily_summary` added in Phase 5), optional `from`/`to`. Returns RFC 4180 CSV with `Content-Disposition: attachment` (`activity_logs` exports completed activities by default, including `kind`, `category`, `times_are_estimated`, `start_fatigue_entry_id`, `start_fatigue_level`, `end_fatigue_entry_id`, and `end_fatigue_level`). |
| `GET` | `/api/v1/export/pdf` | **Phase 4 (Pre-Analytics)** | Query params: `startDate` (`YYYY-MM-DD`, anchored to its `en-NZ` Monday-start week) and `weeks` (positive integer number of consecutive weeks to include). Returns `application/pdf` with `Content-Disposition: attachment`, formatted strictly for **A4 paper** (`210mm × 297mm`) with each Monday–Sunday week placed on dedicated page(s) inside one combined PDF for physical paper analysis. *(Exact section layout & summary content remain provisional and iterative.)* |

---

## 3. Google Antigravity AI Accessibility Architecture (3 Layers)

A core non-functional requirement (NFR-9) is making personal fatigue data effortlessly accessible to Google Antigravity for one-off deep-dive analysis (e.g., *"Look at my last 60 days and tell me which combinations of activities preceded my worst crashes, or whether afternoon rests actually lowered my next-day fatigue"*).

The system supports three complementary access layers, ordered from zero-setup to richest integration:

### Layer 1: OpenAPI-Documented REST API & JSON/CSV Export
- **How Antigravity uses it:**
  1. Reads `GET http://127.0.0.1:8080/api/v1/openapi.json` (or `docs/api-and-ai-access.md`) to understand exact endpoints.
  2. Fetches `GET http://127.0.0.1:8080/api/v1/export/json` or `/api/v1/analytics/triggers` into a temporary local script (Python/Node) for custom statistical exploration, clustering, or visualizations.
- **Strengths:** Completely decoupled from database internals; respects all application formatting; zero credentials needed.

### Layer 2: Read-Only PostgreSQL Role (`fatigue_readonly`) + SQL Views
- **How Antigravity uses it:**
  - Runs safe, read-only ad-hoc SQL queries directly inside the Docker container without any risk of accidentally modifying or deleting personal logs:
    ```powershell
    docker compose exec -T postgres psql -U fatigue_readonly -d fatigue_manager -c "SELECT * FROM v_unified_timeline ORDER BY item_date DESC, item_time DESC LIMIT 30;"
    ```
- **Why this is powerful (even during MVP before Phase 5 analytics exist):**
  - Antigravity can query raw tables (`fatigue_entries`, `activity_logs`, `daily_context_entries`, `daily_factor_templates`, `upcoming_events`, `activity_templates`) and `v_unified_timeline` immediately once Phase 1–3 logging begins, helping explore real collected data (including illness or high-stress days) **before** finalizing Phase 5's automated analytical views and charts.
  - Once Phase 5 analytical views are finalized, both the Web UI and Antigravity's read-only SQL queries will share those exact definitions.

#### Example Ad-Hoc SQL Queries for Antigravity

**1. Recent daily fatigue check-ins, completed activities, active upcoming events, and day-level context (available in MVP):**
```sql
SELECT
  item_date,
  item_type,
  time_of_day,
  title,
  fatigue_level,
  start_fatigue_level,
  end_fatigue_level,
  expected_outcome,
  category,
  is_crash_flare,
  recorded_at,
  notes
FROM v_unified_timeline
WHERE item_date >= CURRENT_DATE - INTERVAL '14 days'
ORDER BY item_date DESC, item_time DESC NULLS FIRST, recorded_at DESC;
```

**2. Average fatigue on days with vs. without a specific daily context factor (e.g., Illness — available in Phase 1+):**
```sql
SELECT
  EXISTS (
    SELECT 1
    FROM daily_context_entries d
    WHERE d.entry_date = f.entry_date
      AND lower(d.label) = 'illness'
  ) AS has_illness,
  COUNT(DISTINCT f.entry_date) AS days,
  ROUND(AVG(f.fatigue_level), 2) AS avg_fatigue
FROM fatigue_entries f
GROUP BY has_illness;
```

**3. Expected outcome vs. immediate observed fatigue shift on completed activities (available in Phase 1.5+):**
```sql
SELECT
  l.activity_name,
  l.kind AS expected_outcome,
  COUNT(*) AS occurrences_with_both_checkins,
  ROUND(AVG(fe_end.fatigue_level - fe_start.fatigue_level), 2) AS avg_immediate_fatigue_delta,
  ROUND(AVG(fe_end.fatigue_level), 2) AS avg_end_fatigue
FROM activity_logs l
JOIN fatigue_entries fe_start ON fe_start.id = l.start_fatigue_entry_id
JOIN fatigue_entries fe_end ON fe_end.id = l.end_fatigue_entry_id
WHERE l.status = 'completed'
GROUP BY l.activity_name, l.kind
ORDER BY avg_immediate_fatigue_delta DESC;
```

**4. Provisional Phase 5 exploratory query *(illustrative — exact analytical view schema & grouping finalized before Phase 5)*:**
```sql
-- Once Phase 5 analytical views are finalized against real data,
-- Antigravity can query shared lag & crash views directly via fatigue_readonly.
SELECT
  activity_name,
  kind,
  category,
  COUNT(*) AS occurrences
FROM activity_logs
WHERE status = 'completed'
GROUP BY activity_name, kind, category
ORDER BY occurrences DESC;
```

### Layer 3: Future Extension Point — Local Read-Only MCP Server
- **Not built in v1**, but cleanly enabled by Layers 1 and 2.
- If the user later wants native tool calls inside Antigravity without shell commands, a thin TypeScript MCP server (e.g., `apps/mcp`) can wrap either the `fatigue_readonly` Postgres connection or `/api/v1/*` and expose read-only tools:
  - `get_recent_summary(days)`
  - `list_crash_days(from, to)`
  - `analyze_activity_triggers(from, to, min_samples)`
  - `query_readonly_sql(sql)` (validated strictly through `fatigue_readonly` role)
- No schema or API redesign is needed to add this later.
