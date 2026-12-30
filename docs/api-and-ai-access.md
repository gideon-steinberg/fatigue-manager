# Fatigue Manager — API Contract & AI Accessibility

> **Status:** Architecture Baseline  
> **API Style:** RESTful JSON over HTTP (`/api/v1`) with OpenAPI 3.1 auto-generation  
> **AI Access:** 3-layer design tailored for ad-hoc analysis in Google Antigravity

---

## 1. REST API Conventions

- **Base URL (via Web Nginx proxy):** `http://127.0.0.1:8080/api/v1`
- **Content Type:** `application/json` (except CSV exports which return `text/csv; charset=utf-8`)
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
| `GET` | `/api/v1/settings` | Fetch singleton settings (`theme` in MVP; analytical threshold fields such as `crashFatigueThreshold`, `crashSpikeDelta`, and `baselineWindowDays` are deferred and added via a Phase 4 migration once formulas are finalized). Timezone (`Pacific/Auckland`) and locale (`en-NZ`) are fixed application constants, not mutable settings. |
| `PATCH` | `/api/v1/settings` | Update mutable settings fields (`theme` in MVP; analytical threshold fields added in Phase 4). |

### 2.3 Fatigue Check-Ins
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/fatigue-entries` | List check-ins (default sort: `entry_date DESC, recorded_at DESC`). Query params: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `crashOnly` (`boolean`). |
| `POST` | `/api/v1/fatigue-entries` | Create a new check-in (`fatigueLevel` 1–10, optional `entryDate` defaulting to today in `Pacific/Auckland` — the sole source of truth for day placement, optional `timeOfDay` defaulting from current `Pacific/Auckland` wall-clock time on today's entries or chosen manually on retroactive entries, `isCrashFlare?`, `notes?`). `recordedAt` is stamped as an audit timestamp recording when the entry was logged and may validly disagree with retroactive `entryDate` (see [ADR-002](adrs/002-postgres-drizzle-and-sql-views.md)). |
| `PATCH` | `/api/v1/fatigue-entries/:id` | Edit an existing check-in (`entryDate`, `timeOfDay`, `fatigueLevel`, `isCrashFlare`, `notes`; preserves the `recordedAt` audit timestamp unaltered). |
| `DELETE` | `/api/v1/fatigue-entries/:id` | Delete a check-in. |

### 2.4 Reusable Activity Library (`activity_templates`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/activity-templates` | List templates (default sort: `lower(name) ASC`). Query params: `kind` (`draining` \| `restorative`), `includeArchived` (`boolean`, default `false`). |
| `POST` | `/api/v1/activity-templates` | Create a draining or restorative activity template (`name` trimmed, `kind`, `defaultImpact?` 1–5, `category?`, `defaultDurationMinutes?`, `notes?`). Returns `409 Conflict` if an active template with the same normalized `(lower(trim(name)), kind)` already exists. |
| `PATCH` | `/api/v1/activity-templates/:id` | Update template fields (including setting or clearing nullable fields like `defaultImpact`; does not alter historical `activity_logs` snapshots). Returns `409 Conflict` if renaming/changing `kind` collides with an existing active template's `(lower(trim(name)), kind)`. |
| `POST` | `/api/v1/activity-templates/:id/archive` | Soft-archive template (`archived_at = now()`). |
| `POST` | `/api/v1/activity-templates/:id/restore` | Unarchive template (`archived_at = NULL`). Returns `409 Conflict` if an active template with the same normalized `(lower(trim(name)), kind)` already exists. |

### 2.5 Daily Activity Logs (`activity_logs`)
| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/activity-logs` | List logged activities (default sort: `activity_date DESC, started_at DESC NULLS LAST, created_at DESC`). Query params: `from`, `to`, `kind`, `category`, `templateId`, `status` (`completed` \| `in_progress` \| `all`, default `completed`). |
| `GET` | `/api/v1/activity-logs/in-progress` | Return the single currently in-progress activity (`{ activity: ActivityLog \| null }`, always `200 OK` so an empty state never triggers a `404`). |
| `POST` | `/api/v1/activity-logs` | Log a **completed** activity directly in one step (either by `activityTemplateId` with optional overrides—prefilling `category` from the template when omitted, and requiring `impactLevel` 1–5 whenever the template has no `defaultImpact`; if `kind` is overridden away from the template's polarity, `activity_template_id` is cleared to `NULL` so logs never mix polarities under one template—or ad-hoc with `activityName` + `kind` + `impactLevel`; accepts optional `category`, `startedAt`, `endedAt`, `durationMinutes`, `timeOfDay`, `notes`). Shared Zod validation rejects `endedAt` without `startedAt` or `endedAt < startedAt` (matching DB `chk_activity_logs_time_order`). |
| `POST` | `/api/v1/activity-logs/start` | Start a new **in-progress** activity (`activityTemplateId` or `activityName` + `kind`, optional `category` prefilled from the template when omitted, optional `startedAt` defaulting to current `Pacific/Auckland` time, optional `notes`; no `impactLevel` required yet; overriding `kind` away from a template's polarity clears `activity_template_id`). Returns `201 Created` with `status: "in_progress"`, or `409 Conflict` (`ACTIVE_ACTIVITY_EXISTS`, returning the active activity summary) if another activity is already in progress. |
| `POST` | `/api/v1/activity-logs/:id/finish` | Finish an in-progress activity: requires actual `impactLevel` (`1–5`), accepts optional `endedAt` (defaults to current `Pacific/Auckland` time, must be `>= startedAt`), optional `startedAt` adjustment, optional `durationMinutes` override (otherwise auto-calculates `Math.max(1, Math.round((endedAt - startedAt) / 60000))`), optional `activityDate` / `timeOfDay` overrides, and optional `category` / `notes`. Transitions `status` to `"completed"`. |
| `PATCH` | `/api/v1/activity-logs/:id` | Update a logged activity (on completed logs: `activityDate`, `activityName`, `kind`—clearing `activity_template_id` if flipped away from the linked template's polarity—`category`, `impactLevel`, `startedAt`, `endedAt`, `durationMinutes`, `timeOfDay`, `notes`; when `startedAt` or `endedAt` is updated on a completed log with both timestamps present and `durationMinutes` is omitted, `durationMinutes` is automatically recalculated from `endedAt - startedAt`; on in-progress logs: `startedAt`—which auto-syncs `activityDate` and `timeOfDay` unless explicitly overridden—`category`, `notes`, `activityName`, `kind`). |
| `DELETE` | `/api/v1/activity-logs/:id` | Delete a completed activity log **or** discard an in-progress activity cleanly. |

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
| `POST` | `/api/v1/events` | Create a strictly single-day upcoming event (`title`, `eventDate`, `startTime?`, `kind?` defaulting to `'draining'` or linked template's `kind`, `expectedImpact?` 1–5, `activityTemplateId?`, `notes?`). Multi-day spans are not supported; events crossing a sleep boundary are logged as separate per-day entries. |
| `PATCH` | `/api/v1/events/:id` | Edit event details (including `kind` and setting or clearing `expectedImpact`) or change status (`completed_without_log`, `cancelled`). |
| `POST` | `/api/v1/events/:id/convert` | Atomically verifies `status = 'upcoming'` (returning `409 Conflict` if already `converted`, `completed_without_log`, or `cancelled`), creates a completed `activity_logs` entry (requiring actual `impactLevel` 1–5, plus optional `kind?`, `category?`—prefilled from the linked template's `category` when omitted—`startedAt?`, `durationMinutes?`, `timeOfDay?`, `notes?`, `activityDate?`, carrying `upcoming_events.start_time` forward into `startedAt` and `timeOfDay` in `Pacific/Auckland` when not explicitly overridden), and sets `upcoming_events.status = 'converted'`. |
| `DELETE` | `/api/v1/events/:id` | Delete an event. |

### 2.8 Unified Timeline (MVP) & Pattern Discovery Analytics (Post-MVP / Final Phase 4)
| Method | Endpoint | Phase | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/timeline` | **MVP (Phase 3)** | Query params: `from`, `to`. Returns day-by-day grouped payload anchored to NZ calendar dates containing day-level `dailyContext` entries, individual fatigue check-ins (using `entry_date` as source of truth and never showing a retroactive `recorded_at` clock time as an `entry_date` wall-clock time), **completed** draining & restorative activity logs, and **active upcoming** single-day events (`status = 'upcoming'`, excluding converted/cancelled/dismissed events so converted events never appear twice). *(Automated crash flags added in Phase 4 once finalized.)* |
| `GET` | `/api/v1/analytics/trends` | **Post-MVP (Phase 4 — Deferred)** | *Provisional:* Query params: `from` + `to` (taking precedence over `range`), or `range=7d\|30d\|90d` (default `30d`). Includes day-level context factor annotations for highlighting affected days; exact series fields and crash rules finalized before Phase 4 once real-world data is collected. |
| `GET` | `/api/v1/analytics/triggers` | **Post-MVP (Phase 4 — Deferred)** | *Provisional:* Query params: `from`, `to`, `minSamples`, `kind` (`all\|draining\|restorative`), `excludeFactorTemplateIds` / `excludeFactorLabels` (optional confounder filter, e.g., excluding illness days). Exact lag-correlation formulas, confounder window semantics, activity grouping/deduplication, and restorative metrics finalized before Phase 4 once real-world data is collected. |

### 2.9 One-Way Data Export (No JSON/CSV Import)
> **Scope Boundary:** Export endpoints are strictly **one-way** for data portability and ad-hoc AI analysis. In-app JSON or CSV import is explicitly out of scope; PostgreSQL `pg_dump` / `pg_restore` (`scripts/backup-db.ps1` and `scripts/restore-db.ps1`) is the sole supported backup and restore mechanism.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/export/json` | Full structured one-way JSON snapshot of settings, activity templates, daily factor templates, fatigue entries, activity logs (including `status`, `category`, `startedAt`, `endedAt`), daily context entries, and events (optional `from`/`to` filter scopes date-bound records while still exporting `settings`, `activityTemplates`, and `dailyFactorTemplates` in full so foreign-key references stay resolvable). Includes schema version & export timestamp metadata. |
| `GET` | `/api/v1/export/csv` | Query params: `dataset` (`fatigue_entries` \| `activity_logs` \| `daily_context_entries` \| `upcoming_events`, plus `daily_summary` added in Phase 4), optional `from`/`to`. Returns RFC 4180 CSV with `Content-Disposition: attachment` (`activity_logs` exports completed activities by default, including `category`). |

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
- **Why this is powerful (even during MVP before Phase 4 analytics exist):**
  - Antigravity can query raw tables (`fatigue_entries`, `activity_logs`, `daily_context_entries`, `daily_factor_templates`, `upcoming_events`, `activity_templates`) and `v_unified_timeline` immediately once Phase 1–3 logging begins, helping explore real collected data (including illness or high-stress days) **before** finalizing Phase 4's automated analytical views and charts.
  - Once Phase 4 analytical views are finalized, both the Web UI and Antigravity's read-only SQL queries will share those exact definitions.

#### Example Ad-Hoc SQL Queries for Antigravity

**1. Recent daily fatigue check-ins, completed activities, active upcoming events, and day-level context (available in MVP):**
```sql
SELECT
  item_date,
  item_type,
  time_of_day,
  title,
  score_or_impact,
  polarity,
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

**3. Expected vs. actual drain on converted single-day upcoming events (available in Phase 2+):**
```sql
SELECT
  e.title,
  e.event_date,
  e.kind,
  e.expected_impact,
  l.impact_level AS actual_impact,
  (l.impact_level - e.expected_impact) AS surprise_delta
FROM upcoming_events e
JOIN activity_logs l ON l.source_event_id = e.id
WHERE e.expected_impact IS NOT NULL
ORDER BY e.event_date DESC;
```

**4. Provisional Phase 4 exploratory query *(illustrative — exact analytical view schema & grouping finalized before Phase 4)*:**
```sql
-- Once Phase 4 analytical views are finalized against real data,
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
