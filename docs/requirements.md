# Fatigue Manager — Requirements Specification

> **Status:** Updated Baseline (Phase 1.5 Activity Check-In Redesign Complete; see [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md))  
> **Implementation Progress:** Phases 0–1.5 Complete ([Phase 1.5 Stage 2 Completion Report](completion-reports/phase-1.5-stage-2-completion-report.md)); Phase 2 (Upcoming Events & Post-Event Conversion) next, followed by Phases 3–4.

---

## 1. Product Vision & Primary Goal

Fatigue Manager is a personal, locally hosted desktop web application built to help the user **log daily fatigue, activities, non-activity daily context (such as illness or stress), and upcoming events** and **discover patterns**—specifically:
- Which activities drain capacity and by how much
- Which restorative activities meaningfully aid recovery
- Which activities or combinations trigger **same-day** or **delayed (1–3 day lag)** fatigue crashes
- Which day-level non-activity factors (e.g., illness, high stress) contextualize or confound fatigue shifts and crashes

Because the application is used during periods of fatigue, minimizing cognitive load and data-entry friction is treated as a first-class requirement. While the underlying data model and core capabilities form a stable baseline, the concrete UI and UX are expected to evolve iteratively through real-world use as the user learns what feels easiest to operate (see the Iterative UX Note in [UI & User Flows](ui-flows.md)).

---

## 2. Functional Requirements

### FR-1: Multi-Check-In Daily Fatigue Logging
1. **Multiple Entries per Day:** Users can record zero, one, or many fatigue check-ins on any calendar day.
2. **Fatigue Scale (1–10):**
   - `1` = Fresh / minimal fatigue
   - `10` = Severe exhaustion (higher number = worse fatigue)
3. **Calendar Date Source of Truth, Time-of-Day Tagging & Audit Timestamp:**
   - Each check-in stores a New Zealand calendar date (`entry_date` in `Pacific/Auckland`, supporting retroactive entry), which is the **sole source of truth** for which day the check-in belongs to.
   - Each check-in also stores an exact audit timestamp (`recorded_at`, defaulting to current New Zealand time in `Pacific/Auckland`) recording when the check-in was entered. For retroactive entries, `entry_date` and `recorded_at` are intentionally allowed to disagree; `recorded_at` is preserved as an audit log (available for future inspection or secondary tie-breaking) and is never overwritten when `entry_date` changes.
   - A time-of-day bucket (`morning`, `afternoon`, `evening`, `night`) is automatically derived from the `Pacific/Auckland` wall-clock time (accounting for NZST/NZDT daylight saving) when logging for today, and can always be selected or overridden manually (especially for retroactive entries).
4. **Crash / PEM Flare Flag:**
   - Each check-in includes an optional explicit boolean toggle (`is_crash_flare`) so the user can manually mark a crash or post-exertional malaise (PEM) flare.
5. **Optional Notes:**
   - Each check-in supports optional free-text notes for qualitative context (e.g., headache, sensory overload, busy morning).
6. **Edit & Delete:** Users can edit or delete past check-ins. Deleting a check-in that is currently linked as any activity's mandatory **ending** fatigue check-in (`end_fatigue_entry_id`) is prevented (with a calm message naming the linked activity so the user can reassign/edit or delete the activity first). Deleting a check-in linked only as an optional **starting** fatigue check-in (`start_fatigue_entry_id`) is permitted and cleanly unlinks it from the activity.

### FR-2: Reusable Activity Library (Expected Outcomes: Draining, Restorative & Neutral)
1. **Expected Outcome (`kind`):** Every library activity is tagged with its **expected outcome**:
   - `draining` — expected to consume personal capacity / raise fatigue
   - `restorative` — expected to aid recovery / lower fatigue
   - `neutral` — expected to have little or no net fatigue impact
   - *Design Note ([ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md)):* `kind` represents the user's **expected outcome** rather than a measured result, helping surface discrepancies when observed fatigue shifts (starting→ending check-ins or delayed Day +1..+3 crashes) differ from expectations. The legacy `1–5` impact scale has been removed everywhere in favor of linked `1–10` fatigue check-ins on logged activities.
2. **Template Fields:**
   - `name` (required, unique per `kind` among active items — trimmed, case-insensitive, so templates with different expected outcomes may share a name while duplicate active items of the same `kind` are prevented)
   - `kind` (`draining` | `restorative` | `neutral` — expected outcome)
   - `category` (optional grouping, e.g., Work, Social, Physical, Cognitive, Errands, Rest)
   - `default_duration_minutes` (optional)
   - `notes` (optional description)
3. **Safe Archiving:** Library activities can be archived (`archived_at`) rather than hard-deleted so historical activity logs retain full integrity.

### FR-3: Daily Activity Logging (Instant & Start/Finish Later, Linked Fatigue Check-Ins)
1. **Library-Backed or Ad-Hoc Entry:**
   - Pick an activity from the library (prefilling expected outcome `kind`, plus `category` and `duration_minutes` when defined on the template — all adjustable for that specific occurrence; changing `kind` away from a template's expected outcome treats that log as an ad-hoc entry by clearing `activity_template_id`), **or**
   - Enter a one-off ad-hoc activity by providing a custom title and expected outcome `kind` (`draining` | `restorative` | `neutral`, with optional `category`).
2. **Linked Starting (Optional) & Ending (Mandatory) Fatigue Check-Ins ([ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md)):**
   - Instead of a `1–5` subjective drain/recovery rating, every newly completed activity links to first-class `fatigue_entries` (`1–10` scale):
     - **Starting fatigue check-in (`start_fatigue_entry_id`) — Optional:** May be omitted (avoiding redundant double check-ins when activities are done back to back or immediately after a standalone check-in), created inline as a new `fatigue_entries` row (with `fatigue_level` `1–10`, optional `is_crash_flare`, optional `time_of_day` / `notes`), **or** linked to an existing recent check-in (e.g., from the same day or the preceding activity's ending check-in).
     - **Ending fatigue check-in (`end_fatigue_entry_id`) — Mandatory** for all newly completed activities: Either created inline as a new `fatigue_entries` row (`1–10`, optional `is_crash_flare` and `notes`) **or** linked to an existing check-in (distinct from `start_fatigue_entry_id` on the same activity).
   - **Shared Check-Ins Across Back-to-Back Activities:** A single `fatigue_entries` row may be linked as Activity 1's ending check-in *and* Activity 2's starting check-in (or Activity 2 may simply omit its starting check-in). A single activity cannot link the exact same check-in row as both its start and end check-in.
   - **Display & Deletion Integrity:** Linked check-ins remain first-class `fatigue_entries` rows (feeding Today, Timeline, and daily fatigue stats). On **Today** (`/today`) and **Timeline** (`/timeline`), activity cards display a concise fatigue summary (e.g., `Fatigue 4 → 7` or `End: 7`) while check-ins also remain visible in the chronological feed with a subtle linked-activity tag so the full check-in stream stays transparent and editable. Deleting a completed activity (or discarding an in-progress activity) keeps linked `fatigue_entries` intact as standalone check-ins — except the **1-click Undo** toast immediately after logging/finishing an activity, which also removes brand-new check-ins created by that save (never deleting pre-existing attached check-ins).
3. **Two Logging Modes — Instant Log vs. Start & Finish Later:**
   - **Instant Completed Log:** Log an activity that has already happened in one step by supplying `activity_date` (defaults to today in `Pacific/Auckland`), expected outcome `kind` (`draining` | `restorative` | `neutral`), optional starting fatigue check-in (new or attach existing), mandatory ending fatigue check-in (new or attach existing), and optional `category`, `started_at` / `ended_at`, `duration_minutes`, `time_of_day`, and `notes`.
   - **Start Now, Finish Later (In-Progress Activity Tracking):**
     - **Start:** Select a library template or enter an ad-hoc title + expected outcome `kind` (plus optional `category`, optional starting fatigue check-in — create new or attach existing — and optional `notes`) and click **Start Activity**. The app immediately persists an `in_progress` activity with an accurate `started_at` timestamp (defaulting to current `Pacific/Auckland` time). Ending fatigue check-in is **not** recorded at start time.
     - **Single Active Activity Limit:** Only **one** activity can be in progress at a time. Attempting to start another activity while one is already in progress prompts the user to **Finish** or **Discard** the current in-progress activity first.
     - **Calm Display (No Ticking Timer):** While in progress, the UI displays only the calm start timestamp (e.g., `Started 14:20`, or `Started 29 Dec, 14:20` if started on an earlier day; plus the starting fatigue score if one was recorded) — never a ticking stopwatch — to avoid cognitive stress or time pressure.
     - **Finish:** When finishing an in-progress activity, `ended_at` defaults to the current `Pacific/Auckland` time, and `duration_minutes` is automatically calculated from `ended_at - started_at`. Both `started_at` and `ended_at` are editable before saving (e.g., if the activity ended earlier outside the house or the user forgot to stop it). The user records or attaches the **mandatory ending fatigue check-in** (`1–10`, optional `is_crash_flare` / `notes`), may also add/change/clear the optional starting fatigue check-in if needed, and may adjust optional `category` and `notes`. Completing the activity transitions it to `completed` and anchors `activity_date` and `time_of_day` from `started_at` in `Pacific/Auckland` (overridable if needed).
     - **Discard:** The user can discard/cancel an in-progress activity at any time (e.g., if started by mistake or forgotten), removing the activity cleanly without cluttering completed logs or analytics while **preserving** any linked starting fatigue check-in as a standalone `fatigue_entries` row.
     - **Excluded from Analytics Until Finished:** In-progress activities are excluded from daily activity summaries, timelines, and Day 0..+3 lag analysis until finished (`completed`).
4. **Per-Log Fields:**
   - `status` (`in_progress` | `completed`)
   - `activity_date` (required, defaults to today — or `started_at`'s date — in `Pacific/Auckland`)
   - `kind` (`draining` | `restorative` | `neutral` — expected outcome)
   - `category` (optional grouping snapshot, e.g., `Physical`, `Cognitive`, `Social`, `Errands`, `Rest` — prefilled from a linked template when set, adjustable or entered on ad-hoc entries so historical category data is preserved for pattern discovery)
   - `start_fatigue_entry_id` (optional FK to `fatigue_entries`; may be set at start, finish, instant log, or edit)
   - `end_fatigue_entry_id` (mandatory FK to `fatigue_entries` for all completed activities, enforced at the PostgreSQL level via `chk_activity_logs_status_fields`; `NULL` while `in_progress`)
   - `started_at` (optional exact timestamp for instant logs; required when started in progress)
   - `ended_at` (optional exact timestamp; defaults to now when finishing an in-progress activity, must be `>= started_at`)
   - `duration_minutes` (optional positive integer; auto-calculated from `ended_at - started_at` when finished)
   - `time_of_day` (optional — auto-derived from `started_at` in `Pacific/Auckland` when available, overridable)
   - `notes` (optional free-text)
5. **Multiple Completed Logs per Day:** Any number of completed activities can be logged on a given day.
6. **Legacy Phase 1 Activity Migration (Completed & Retired):**
   - Existing completed Phase 1 `activity_logs` were preserved during Stage 1 with `end_fatigue_entry_id = NULL`, backfilled via the temporary `/migration` flow, and locked in via Stage 2 migration `0003_phase15_activity_checkins_stage2.sql` (which enforces `end_fatigue_entry_id IS NOT NULL` on all completed rows at the database level and retired `/migration`).

### FR-4: Upcoming Events & Post-Event Conversion (Strictly Single-Day)
1. **Strictly Single-Day Event Rule:**
   - Every upcoming event is strictly a **single New Zealand calendar day** (`event_date`). Multi-day event spans are not supported; if an event or trip crosses a sleep boundary (i.e. spans more than one calendar day), it must be entered and logged as separate per-day events/activities.
2. **Event Capture:**
   - `title` (required)
   - `event_date` (required, single New Zealand calendar date) and optional `start_time`
   - `kind` (`draining` | `restorative` | `neutral` — expected outcome; defaults to `draining`, or inherited from linked template when selected)
   - Optional link to an Activity Library template (`activity_template_id`)
   - Optional `notes`
   - `status`: `upcoming` | `converted` | `completed_without_log` | `cancelled`
   - *(Note: The legacy `1–5` `expected_impact` field has been removed per [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md).)*
3. **Visibility:** Upcoming events appear on a dedicated upcoming list/calendar, on the **Today** review screen (`/today`), and alongside the unified timeline so future demand is visible in context of current fatigue—never on the default logging-only landing screen (`/`).
4. **Post-Event Conversion:**
   - Once an upcoming event's calendar date has strictly passed (`event_date < today` in `Pacific/Auckland`), the UI surfaces a gentle, dismissible prompt on the **Today** (`/today`) and **Activities & Events** (`/library`) views to convert the event into a logged `activity_log`. (Events scheduled for *today* remain in Coming Up with an optional manual "Log now" action rather than prematurely claiming they have passed.)
   - During conversion, the user confirms or adjusts expected outcome `kind` (`draining` | `restorative` | `neutral`), optionally records or attaches a **starting fatigue check-in**, records or attaches the **mandatory ending fatigue check-in** (`1–10`, optional `is_crash_flare` / `notes`), and sets optional `category` (prefilled from a linked template's `category` when available), duration, and notes before saving.
   - The resulting activity log links back to the originating `event_id` to prevent duplicate conversions and preserve traceability.

### FR-5: Unified Timeline (MVP) & Pattern Discovery Visualizations (Post-MVP / Final Phase)
1. **Unified Day / Week Timeline *(MVP — Phase 3)*:**
   - Displays day-level daily context entries (FR-8, rendered as day-level pills/notes rather than timestamped clock events), fatigue check-ins (including subtle linked-activity tags for check-ins attached to activities), completed activities (showing expected outcome `kind` and start→end fatigue summary), and upcoming events on a single chronological view (day and 7-day week modes).
2. **Pattern Discovery & Statistical Analysis *(Post-MVP — Deferred to Final Phase 4)*:**
   - **Deferral Policy:** Automated fatigue trend analytics, crash-detection formulas, and Day `0..+3` trigger/recovery lag correlations are explicitly **not part of the MVP**. Exact analytical definitions will be finalized in a dedicated design pass before Phase 4 once real-world personal data has been collected (during MVP, the user and Google Antigravity can already explore raw collected data via SQL and exports).
   - **Provisional Phase 4 Scope (to be refined against real data):**
     - **Fatigue Trend Charts:** Daily average, peak (max), and minimum fatigue plotted over selectable windows (`7d`, `30d`, `90d`, or custom date range), plus a time-of-day profile across Morning, Afternoon, Evening, and Night, with crash days highlighted and affected days annotated with day-level context factors (e.g., illness, high stress).
     - **Immediate Shift & Expectation-vs-Reality Comparisons:** Comparing each activity's expected outcome (`draining` | `restorative` | `neutral`) against both immediate observed fatigue change (`end_fatigue_level - start_fatigue_level` when both check-ins exist) and delayed Day `0..+3` fatigue outcomes to highlight unexpected drains or recoveries.
     - **Crash & Trigger Analysis (Immediate & Delayed Lag):** Combining manual PEM flags (`is_crash_flare`), configurable absolute fatigue thresholds, and relative baseline spikes, paired with recurring-activity and category-level lag summaries (`Day 0` through `Day +3`, leveraging the `category` snapshot captured on `activity_logs`) displaying sample sizes (`n`), small-sample guardrails (`n < 3`), and confounder filtering to optionally exclude days flagged with specific daily context factors (e.g., exclude illness days from activity-lag calculations).
     - *Deferred Analytical Design Decisions (to resolve before Phase 4):* Exact rolling baseline window semantics (calendar days vs. logged days), apples-to-apples spike comparisons (`avg` vs. rolling `avg`, `max` vs. rolling `max`), canonical template/ad-hoc activity grouping & same-day deduplication, restorative metric framing (e.g., `D+1 − D+0` recovery shift vs. non-activity baseline to avoid reverse-causality confounding), and confounder-exclusion window semantics (whether excluding a daily factor like illness filters only activity day `D` or also outcome days `D..D+3`).

### FR-6: One-Way Data Export & User Settings
1. **UI & API Export (One-Way Only):** One-click export of all personal data in:
   - **JSON** (complete structured snapshot of activity templates, daily factor templates, check-ins, activity logs, daily context entries, events, and settings for portability and ad-hoc AI analysis — **read-only export; JSON import is explicitly out of scope**)
   - **CSV** (clean tabular downloads suitable for spreadsheets or external scripts, including `daily_context_entries`)
   - Full database backup and restore uses PostgreSQL `pg_dump` / `pg_restore` (`scripts/backup-db.ps1` and `scripts/restore-db.ps1`), not JSON import.
2. **Configurable Preferences:**
   - Theme preference (`light` default | `dark`) *(MVP)*
   - Analytical crash-detection preferences (e.g., `crashFatigueThreshold`, `crashSpikeDelta`, `baselineWindowDays`) *(deferred to Phase 4 — added to `user_settings` via a Phase 4 migration once analytical formulas are finalized)*
   - *(Note: Timezone `Pacific/Auckland` and locale `en-NZ` are fixed application-wide per NFR-12 and are not user-configurable; Settings may display them read-only for reference.)*

### FR-7: Dedicated Logging-Only Default Screen & Separate Today Review Screen
1. **Default Landing Screen (`/`, Log):**
   - Opening the application lands directly on a calm, distraction-free **Log** screen containing **only** quick logging controls:
     - **Quick Fatigue Check-In** (FR-1)
     - **Quick Activity Logging** — both instant completed logging and **Start Activity** (FR-3)
     - **Active In-Progress Activity Card** (shown only while an activity is in progress, allowing the user to **Finish** or **Discard** it)
     - **Compact Daily Context Quick-Add** (collapsed by default to preserve visual quiet; expands inline to log a day-level non-activity factor/note or copy yesterday's factors per FR-8)
   - To minimize cognitive load on high-fatigue days, the default screen MUST NOT display today's log feed, upcoming events, post-event conversion banners, legacy activity migration banners, charts, or summary dashboards.
2. **Separate Today Review Screen (`/today`, Today):**
   - The **Today** screen remains accessible from the persistent navigation sidebar as a **review-only daily view** displaying:
     - Today's day-level **Daily Context** factors/notes (with inline add/edit/delete per FR-8)
     - Today's chronological log feed (fatigue check-ins with subtle linked-activity tags, and completed activities showing expected outcome + start→end fatigue summary, with edit/delete actions)
     - **Coming Up** preview (upcoming events over the next 7 days)
     - Gentle post-event conversion prompts for past upcoming events (FR-4)
   - Primary quick check-in and activity logging lives on the default **Log** screen (`/`).

### FR-8: Daily Context Tracking (Non-Activity Factors & Notes)
1. **Day-Level Non-Activity Scope (Strictly Single-Day):**
   - Users can record non-activity contextual information that applies to a specific New Zealand calendar day (`entry_date` in `Pacific/Auckland`, supporting retroactive entry)—such as illness, high stress, migraine, weather shifts, or medication changes—distinct from logged activities.
   - Like upcoming events (FR-4), every daily context entry is strictly a **single New Zealand calendar day** (`entry_date`). Multi-day date ranges are not supported; ongoing conditions (e.g., a 3-day cold) are logged as separate single-day entries.
2. **Multiple Entries per Day — Reusable Factors or One-Off Labels:**
   - Users can record zero, one, or many daily context entries on any calendar day (e.g., logging both `"Illness"` and `"High stress"` as separate entries on the same day).
   - **Reusable Factor Library (`daily_factor_templates`):** Users can maintain a lightweight library of reusable factor labels (`name`, unique among active items; optional `category`, e.g., Health, Stress, Environment; optional `notes`), with safe soft-archiving (`archived_at`) so historical entries remain intact—plus an optional `"Also save as reusable factor"` convenience when entering a one-off label.
   - **One-Off Ad-Hoc Entries:** Users can also type a custom one-off title (`label`) without creating a library item.
3. **No Severity or Intensity Scale:**
   - Daily context entries intentionally carry **no** numeric rating, severity scale, or polarity—noting the factor's presence (`label`) plus optional free-text `notes` is sufficient, keeping logging friction minimal.
4. **"Copy from Yesterday" Convenience Shortcut:**
   - To make multi-day stretches (such as a multi-day illness or stressful week) effortless without adding date-range complexity, the logging UI offers a lightweight **"Copy from yesterday"** shortcut when the previous calendar day has recorded daily context entries.
   - Copying creates single-day entries for the target date (defaulting to today in `Pacific/Auckland`) while skipping any factor already present on the target date (matched by `factor_template_id` **or** trimmed case-insensitive `label`, so templated and ad-hoc entries with the same name still deduplicate cleanly) so repeated clicks never create accidental duplicates. Manual logging still permits adding multiple entries (including multiple notes for the same factor) on the same day if desired.
5. **Visibility, Edit/Delete, Exports & Analytics Integration:**
   - **Logging & Review:** Logged via a compact, collapsed-by-default quick-add control on the default **Log** screen (`/`), and viewed, added, edited, or deleted as day-level context pills/items on **Today** (`/today`) and **Timeline** (`/timeline`). Reusable factors are managed in a dedicated **Daily Factors** tab under `/library`.
   - **Exports & AI Access:** Included in JSON exports, CSV exports (`daily_context_entries`), `v_unified_timeline`, and direct `fatigue_readonly` SQL queries.
   - **Phase 4 Pattern Discovery:** Surfaced as day annotations on trend charts and supported as confounder filters (e.g., excluding `"Illness"` days) in Day `0..+3` activity-lag analysis once Phase 4 analytics are finalized.

---

## 3. Non-Functional Requirements

| ID | Category | Requirement |
|---|---|---|
| **NFR-1** | **Single-User Scope** | Personal use only; no multi-user accounts, tenancy, or sharing workflows. |
| **NFR-2** | **Local-Only Execution** | Runs strictly on the user's local machine (`127.0.0.1` / `localhost`). No cloud backend, telemetry, or external SaaS dependencies. |
| **NFR-3** | **No Authentication** | Direct access on `localhost` with no login screen or session/password management. |
| **NFR-4** | **Desktop Google Chrome Only** | Strictly targets desktop **Google Chrome** on the host machine. Google Chrome is the only browser that requires testing, design consideration, or support—no cross-browser compatibility workarounds (Firefox, Safari/WebKit, Edge, etc.) or mobile layouts are required. |
| **NFR-5** | **Containerized Runtime** | Runs via Docker (`docker compose up`), bundling PostgreSQL, API, and Web UI with healthchecks and persistent storage. |
| **NFR-6** | **TypeScript Full Stack** | React (Vite) frontend + Fastify backend in strict TypeScript, backed by PostgreSQL. |
| **NFR-7** | **Data Durability & Backup** | PostgreSQL data persists in a named Docker volume (`fatigue_pgdata`). `pg_dump` / `pg_restore` backup scripts and a dedicated database backup & restore guide (`docs/database-backup.md`, authored in Phase 1 once daily logging begins) are the authoritative backup and restore path across container/volume rebuilds and machine migrations. In-app JSON/CSV exports provide one-way portability and AI analysis access (JSON import is explicitly out of scope). |
| **NFR-8** | **Low-Cognitive-Load UX** | Calm light mode by default (with optional dark mode toggle), gentle low-glare contrast, minimal visual clutter, fast logging (target ≤ 2–3 clicks for a fatigue check-in), zero punitive streaks or gamification. Concrete screen layouts and interaction flows remain intentionally flexible and expected to evolve with real-world use (see [UI & User Flows](ui-flows.md)). |
| **NFR-9** | **AI Accessibility (Antigravity)** | Data must be cleanly queryable by Google Antigravity for ad-hoc analysis via: (1) OpenAPI-documented REST API & JSON/CSV exports, (2) a dedicated read-only PostgreSQL role with documented analytical SQL views, and (3) a clean extension path for a local MCP server. |
| **NFR-10** | **AI-Authored Maintainability** | 100% of code will be written and maintained by Google Antigravity. Architecture must favor strict static typing, shared schemas, conventional patterns, automated tests, and thorough documentation/ADRs. |
| **NFR-11** | **Automated E2E Verification (Playwright)** | The application must include a containerized Playwright end-to-end test suite (Chromium desktop `1440×900`) running against an isolated, ephemeral Docker Compose test stack (never touching the user's live data volume). The suite must cover core user journeys, strict runtime hygiene (zero uncaught console/page errors or unexpected 4xx/5xx responses), and—in Phase 4 once analytics are finalized—end-to-end UI analytics verification, executed by Antigravity on a tiered cadence (targeted during work, full suite before finishing features/phases or on request). |
| **NFR-12** | **New Zealand Timezone & Locale Only** | The application operates exclusively in the **New Zealand timezone (`Pacific/Auckland`)**, automatically accounting for New Zealand daylight saving transitions (NZST `UTC+12` ↔ NZDT `UTC+13`) via IANA timezone rules rather than fixed UTC offsets. All UI date, time, and number formatting must use the **New Zealand locale (`en-NZ`)** (e.g., day-first dates such as `30 Dec 2026` / `30/12/2026`, Monday-start weeks — never `en-US`). |
| **NFR-13** | **Production Database Separation** | The live personal database volume (`fatigue_pgdata`) MUST ONLY be mounted by the daily-use production Compose stack (`docker-compose.yml`, project `fatigue-manager`, `127.0.0.1:8080`). All development verification, experimental migration checks, manual WIP browser previews, and automated E2E test runs MUST execute against the isolated ephemeral test stack (`docker-compose.test.yml`, project `fatigue-e2e`, `tmpfs` PostgreSQL `fatigue_manager_test`, `127.0.0.1:8081`) so development and testing NEVER mount, mutate, or collide with `fatigue_pgdata` or the daily-use app on `127.0.0.1:8080`. Updating the daily-use app after verified changes is simply rebuilding containers (`docker compose up --build -d`) and refreshing Chrome (`F5`)—no hot-reloading dev stack or automatic in-browser refresh mechanism is required. |

---

## 4. Explicit Non-Goals (Always out of scope)

- Multi-user authentication, roles, or cloud sync
- Mobile native apps, mobile-responsive layouts, or offline-first PWA synchronization
- Cross-browser compatibility or testing (Firefox, Safari/WebKit, Edge, etc.) — desktop Google Chrome is the sole supported browser
- Multi-timezone support, user-configurable timezone switching, or localization/i18n outside the New Zealand timezone (`Pacific/Auckland`) and New Zealand locale (`en-NZ`)
- **Sleep quality / sleep duration tracking:** Explicitly out of scope; the user tracks sleep quality separately if required. If start-of-day baseline fatigue is needed, the user simply logs a fatigue check-in or adds a `"fatigue start of day"` template.
- **In-app JSON or CSV data import:** Explicitly out of scope. JSON/CSV exports are strictly one-way for portability and ad-hoc AI analysis; database-level `pg_dump` / `pg_restore` is the sole supported restore mechanism.
- **Multi-day upcoming event or daily context spans:** Both upcoming events (`event_date`) and daily context entries (`entry_date`) are strictly single-day records. Any event or ongoing condition crossing a sleep boundary (calendar day) is logged as separate per-day entries (with a "Copy from yesterday" shortcut for daily context per FR-8).
- External calendar integrations (Google Calendar / Outlook sync)
- Wearable/biometric integrations (Garmin, Apple Health, Oura)
- Medical diagnosis or automated clinical recommendations (the tool surfaces personal correlations and trends only)
