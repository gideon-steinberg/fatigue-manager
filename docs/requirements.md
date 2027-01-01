# Fatigue Manager — Requirements Specification

> **Status:** Updated Baseline (Phase 3.1 Complete — MVP + Graphical Single-Day Timeline Complete; **Phase 4** Printable A4 Weekly PDF Export Next, followed by Phases 5–7 — see [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md))  
> **Implementation Progress:** Phases 0–3.1 Complete ([Phase 3.1 Completion Report](completion-reports/phase-3.1-completion-report.md)); **Phase 4** (Printable A4 Weekly PDF Export) next, followed by **Phases 5–7**.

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
3. **Calendar Date Source of Truth, Optional Domain Timestamp & Audit Timestamp:**
   - Each check-in stores a New Zealand calendar date (`entry_date` in `Pacific/Auckland`, supporting retroactive entry), which is the **sole source of truth** for which day the check-in belongs to.
   - Each check-in stores an optional editable domain timestamp (`occurred_at`, validated to fall on `entry_date` in `Pacific/Auckland` when set — defaulting to `now()` on live same-day entries and `NULL` on prior-day retroactive entries when omitted). Time-of-day buckets (`morning`/`afternoon`/`evening`/`night`) are not stored or prompted; time of day can be inferred directly from timestamps if needed.
   - Each check-in also stores an exact audit timestamp (`recorded_at`, defaulting to current New Zealand time in `Pacific/Auckland`) recording when the check-in was entered. For retroactive entries, `entry_date`/`occurred_at` and `recorded_at` are intentionally allowed to disagree; `recorded_at` is preserved as an audit log (available for future inspection or secondary tie-breaking) and is never overwritten when `entry_date` or `occurred_at` changes.
4. **Optional Notes:**
   - Each check-in supports optional free-text notes for qualitative context (e.g., headache, sensory overload, busy morning).
5. **Edit & Delete:** Users can edit or delete past check-ins. Deleting a check-in that is currently linked as any activity's mandatory **ending** fatigue check-in (`end_fatigue_entry_id`) is prevented (with a calm message naming the linked activity so the user can reassign/edit or delete the activity first). Deleting a check-in linked only as an optional **starting** fatigue check-in (`start_fatigue_entry_id`) is permitted and cleanly unlinks it from the activity.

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

### FR-3: Daily Activity Logging (Strictly Single-Day, Auto-Calculated Duration, Estimated Times & Linked Fatigue Check-Ins)
1. **Strictly Single-Day Rule (No Midnight-Crossing Activities):**
   - Every logged activity belongs to a single New Zealand calendar day (`activity_date` in `Pacific/Auckland`). Activities crossing midnight (spanning a calendar day / sleep boundary) are **not supported**; if an activity spans midnight, it must be split and logged as separate per-day activities.
   - When `started_at` and/or `ended_at` are provided, both timestamps must fall on `activity_date` in `Pacific/Auckland` (`ended_at >= started_at`).
2. **Library-Backed or Ad-Hoc Entry:**
   - Pick an activity from the library (prefilling expected outcome `kind` and `category` when defined on the template — both adjustable for that specific occurrence; changing `kind` away from a template's expected outcome treats that log as an ad-hoc entry by clearing `activity_template_id`), **or**
   - Enter a one-off ad-hoc activity by providing a custom title and expected outcome `kind` (`draining` | `restorative` | `neutral`, with optional `category`).
3. **Linked Starting (Optional) & Ending (Mandatory) Fatigue Check-Ins ([ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md)):**
   - Instead of a `1–5` subjective drain/recovery rating, every newly completed activity links to first-class `fatigue_entries` (`1–10` scale):
     - **Starting fatigue check-in (`start_fatigue_entry_id`) — Optional:** May be omitted (avoiding redundant double check-ins when activities are done back to back or immediately after a standalone check-in), created inline as a new `fatigue_entries` row (with `fatigue_level` `1–10`, optional `occurred_at` / `notes`), **or** linked to an existing recent check-in (e.g., from the same day or the preceding activity's ending check-in).
     - **Ending fatigue check-in (`end_fatigue_entry_id`) — Mandatory** for all newly completed activities: Either created inline as a new `fatigue_entries` row (`1–10`, optional `occurred_at` and `notes`) **or** linked to an existing check-in (distinct from `start_fatigue_entry_id` on the same activity).
   - **Shared Check-Ins Across Back-to-Back Activities:** A single `fatigue_entries` row may be linked as Activity 1's ending check-in *and* Activity 2's starting check-in (or Activity 2 may simply omit its starting check-in). A single activity cannot link the exact same check-in row as both its start and end check-in.
   - **Display & Deletion Integrity:** Linked check-ins remain first-class `fatigue_entries` rows (feeding Today, Timeline, and daily fatigue stats). On **Today** (`/today`) and **Timeline** (`/timeline`), activity cards display a concise fatigue summary (e.g., `Fatigue 4 → 7` or `End: 7`) while check-ins also remain visible in the chronological feed with a subtle linked-activity tag so the full check-in stream stays transparent and editable. Deleting a completed activity (or discarding an in-progress activity) keeps linked `fatigue_entries` intact as standalone check-ins — except the **1-click Undo** toast immediately after logging/finishing an activity, which also removes brand-new check-ins created by that save (never deleting pre-existing attached check-ins).
4. **Automatic Duration Calculation (No Manual Duration Entry) & Estimated Times Toggle *(Phase 1.6)*:**
   - **Auto-Calculated Duration Only:** Manual `duration_minutes` input is **removed** from all activity logging, editing, finishing, and event-conversion UI forms. Supplying `activity_date` plus `start` and `end` times is sufficient — `duration_minutes` is automatically calculated from `ended_at - started_at` (rounded to whole minutes, minimum `1`, displayed live as a read-only derived value in the UI) and stored as `NULL` when start and end times are not both provided.
   - **Estimated Start/End Times (`times_are_estimated`):** Consistently available wherever start and end times are entered or edited (instant/retroactive logging on `/`, finishing an in-progress activity, editing an activity on `/today`, `/timeline`, or `/data-check`, and Phase 2 post-event conversion). Allows the user to enter rough start/end times and toggle `"Times are an estimate"` (`times_are_estimated = true`), visually distinguishing approximate times (e.g., `~14:00–15:30 (est.)` / `Est.` pill) from exact recorded times. Forced to `false` when no start/end times are present.
5. **Two Logging Modes — Instant Log vs. Start & Finish Later:**
   - **Instant Completed Log (Current or Retroactive):** Log an activity that has already happened in one step by supplying `activity_date` (defaults to today in `Pacific/Auckland`), expected outcome `kind` (`draining` | `restorative` | `neutral`), optional starting fatigue check-in (new or attach existing), mandatory ending fatigue check-in (new or attach existing), and optional `category`, same-day `started_at` / `ended_at` (which automatically calculate `duration_minutes`), `times_are_estimated`, and `notes`.
   - **Start Now, Finish Later (In-Progress Activity Tracking):**
     - **Start:** Select a library template or enter an ad-hoc title + expected outcome `kind` (plus optional `category`, optional starting fatigue check-in — create new or attach existing — and optional `notes`) and click **Start Activity**. The app immediately persists an `in_progress` activity with an accurate `started_at` timestamp (defaulting to current `Pacific/Auckland` time). Ending fatigue check-in is **not** recorded at start time.
     - **Single Active Activity Limit:** Only **one** activity can be in progress at a time. Attempting to start another activity while one is already in progress prompts the user to **Finish** or **Discard** the current in-progress activity first.
     - **Calm Display (No Ticking Timer):** While in progress, the UI displays only the calm start timestamp (e.g., `Started 14:20`, or `Started 29 Dec, 14:20` if started on an earlier day; plus the starting fatigue score if one was recorded) — never a ticking stopwatch — to avoid cognitive stress or time pressure.
     - **Finish:** When finishing an in-progress activity, `ended_at` defaults to the current `Pacific/Auckland` time (or same-day time if forgotten from an earlier day — activities crossing midnight are not supported), `duration_minutes` is automatically calculated from `ended_at - started_at` (with no manual duration input), and both `started_at` and `ended_at` are editable before saving along with the `"Times are an estimate"` toggle (useful if the user forgot to stop the activity and estimates when it actually ended). The user records or attaches the **mandatory ending fatigue check-in** (`1–10`, optional `notes`), may also add/change/clear the optional starting fatigue check-in if needed, and may adjust optional `category` and `notes`. Completing the activity transitions it to `completed` and anchors `activity_date` from `started_at` in `Pacific/Auckland` (overridable if needed).
     - **Discard:** The user can discard/cancel an in-progress activity at any time (e.g., if started by mistake or forgotten), removing the activity cleanly without cluttering completed logs or analytics while **preserving** any linked starting fatigue check-in as a standalone `fatigue_entries` row.
     - **Excluded from Analytics Until Finished:** In-progress activities are excluded from daily activity summaries, timelines, PDF exports, and Day 0..+3 lag analysis until finished (`completed`).
6. **Per-Log Fields:**
   - `status` (`in_progress` | `completed`)
   - `activity_date` (required, single NZ calendar day in `Pacific/Auckland`, defaults to today — or `started_at`'s date)
   - `kind` (`draining` | `restorative` | `neutral` — expected outcome)
   - `category` (optional grouping snapshot, e.g., `Physical`, `Cognitive`, `Social`, `Errands`, `Rest` — prefilled from a linked template when set, adjustable or entered on ad-hoc entries so historical category data is preserved for pattern discovery)
   - `start_fatigue_entry_id` (optional FK to `fatigue_entries`; may be set at start, finish, instant log, or edit)
   - `end_fatigue_entry_id` (mandatory FK to `fatigue_entries` for all completed activities, enforced at the PostgreSQL level via `chk_activity_logs_status_fields`; `NULL` while `in_progress`)
   - `started_at` (optional exact or estimated timestamp on `activity_date` for instant logs; required when started in progress)
   - `ended_at` (optional exact or estimated timestamp on `activity_date`; defaults to now when finishing an in-progress activity, must be `>= started_at` and on the same NZ calendar date as `activity_date`)
   - `times_are_estimated` (`boolean`, default `false`; marks `started_at`/`ended_at` as approximate estimates; only `true` when timestamps are provided)
   - `duration_minutes` (derived positive integer, `NULL` while `in_progress` or when start/end times are not both present; automatically calculated from `ended_at - started_at`, no manual UI entry)
   - `notes` (optional free-text)
7. **Multiple Completed Logs per Day:** Any number of completed activities can be logged on a given day.
8. **Legacy Phase 1 Activity Migration (Completed & Retired):**
   - Existing completed Phase 1 `activity_logs` were preserved during Stage 1 with `end_fatigue_entry_id = NULL`, backfilled via the temporary `/migration` flow, and locked in via Stage 2 migration `0003_phase15_activity_checkins_stage2.sql` (which enforces `end_fatigue_entry_id IS NOT NULL` on all completed rows at the database level and retired `/migration`).

### FR-4: Upcoming Events & Post-Event Conversion (Strictly Single-Day)
1. **Strictly Single-Day Rule (Events & Activities — No Midnight Crossing):**
   - Every upcoming event (`event_date`) **and** every logged activity (`activity_date`, per FR-3) is strictly confined to a **single New Zealand calendar day** in `Pacific/Auckland`.
   - Multi-day spans and **activities or events crossing midnight** are **not supported**. If an event, trip, or activity crosses midnight (a calendar day / sleep boundary), it must be entered and logged as separate per-day events/activities.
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
   - During conversion, the user confirms or adjusts expected outcome `kind` (`draining` | `restorative` | `neutral`), optionally records or attaches a **starting fatigue check-in**, records or attaches the **mandatory ending fatigue check-in** (`1–10`, optional `notes`), optionally provides same-day start/end times (automatically calculating duration with no manual duration input, plus the `"Times are an estimate"` toggle), and sets optional `category` (prefilled from a linked template's `category` when available) and `notes` before saving.
   - The resulting activity log links back to the originating `event_id` to prevent duplicate conversions and preserve traceability.

### FR-5: Unified Timeline (MVP — Phases 3 & 3.1) & Pattern Discovery Visualizations (Post-MVP — Phase 5)
1. **Unified Day / Week Timeline List View *(MVP — Phase 3)*:**
   - Displays day-level daily context entries (FR-8, rendered as day-level pills/notes rather than timestamped clock events), fatigue check-ins (including subtle linked-activity tags for check-ins attached to activities), completed activities (showing expected outcome `kind`, start→end fatigue summary, and estimated-time indicator when applicable), and upcoming events on a single chronological view (day and 7-day week modes).
2. **Graphical Single-Day Timeline View *(MVP Enhancement — Phase 3.1)*:**
   - **Persistent `List` | `Chart` View Toggle:** The `/timeline` header displays a `List | Chart` toggle at all times, defaulting to **`List`**.
   - **Strictly Single-Day Chart Scope:** `Chart` view is strictly **single-day only** (per FR-4's single-day boundary and because sleep resets/alters fatigue across calendar days, making continuous multi-day clock plots misleading). The `Day | 7-Day Week` selector appears **only in `List` mode** and does not affect `Chart` mode; in `Chart` mode, date navigation (`Prev` / `Today` / `Next` / date picker) steps one calendar day at a time.
   - **Axes & Visual Guides:**
     - **Y-Axis:** Fatigue level (`1–10`, fixed scale `1` to `10`), with subtle, low-glare horizontal background zone shading for low (`1–3`), moderate (`4–6`), and high (`7–10`) fatigue bands (visual reading aid only — no Phase 5 crash thresholds or rolling baselines).
     - **X-Axis:** Defaults to a consistent **`05:00–22:00`** daytime window (`Pacific/Auckland` 24-hour local time, `en-NZ` formatting, aligned with the user's `21:00 → 05:00` sleep cycle), automatically expanding to enclosing whole hours whenever a day contains timed entries before `05:00` or after `22:00`, with a one-click **`Full 24h`** (`00:00–24:00`) toggle in the chart header. Uses 1-hour ticks when spacing permits (automatically stepping to 2-hour ticks in narrower/24-hour views).
   - **Plotted Data & Layout:**
     - **Day-Level Daily Context Badges:** Displayed across the top of the day's chart (e.g., `Illness`, `High stress` pills).
     - **Fatigue Check-Ins Curve:** Plots all timed fatigue check-ins (`occurred_at IS NOT NULL`) for the selected `entry_date` at their `Pacific/Auckland` local clock times, connecting them sequentially within the day with a line and clear point markers (unlogged days render neutrally without plotting false `0` values).
     - **Completed Activities (Label-Aware Shared-X-Axis Swimlane + Subtle Vertical Shading):** Directly beneath the fatigue curve, a dedicated activity swimlane/track shares the exact same time axis. Completed activities with both `started_at` and `ended_at` render as horizontal bars colored by expected outcome (`draining` | `restorative` | `neutral`, with a dashed outline/visual cue when `times_are_estimated = true`), and completed activities with only `started_at` render as distinct point/pin markers. Every timed activity displays a readable label: wide bars place labels inside the bar, while narrow bars and pins place labels outside-right (flipping outside-left near the right axis edge) with label-aware multi-row staggering so overlapping spans and adjacent short activities never hide or collide. Subtle translucent vertical bands project upward from timed activity spans into the fatigue plot behind the curve so fatigue shifts during and after activities are immediately visible. In-progress activities remain excluded.
     - **Untimed Entries Strip:** Retroactive fatigue check-ins without a clock time (`occurred_at IS NULL`) and completed activities without a start time (`started_at IS NULL`) are kept off the clock X-axis and surfaced in a subtle **"Untimed entries"** strip directly beneath the chart (never plotted at invented fallback times).
   - **Desktop Legibility, Hover Crosshair & Calm Scope:** Shares the app-wide wide desktop container (`max-w-[1600px]`, designed for `1920×1080` screens) with 1:1 CSS-pixel SVG sizing, crisp `13px` auxiliary typography, and horizontal track headers (`Fatigue (1–10)` and `Activities`). Hovering over any fatigue point or activity bar/marker displays a subtle vertical crosshair spanning both tracks alongside a rich tooltip (fatigue score, time, linked-activity tags, activity expected outcome, time range + `est.` badge, auto-calculated duration, start→end fatigue summary, category, and notes). Editing/deleting and upcoming events remain in `List` view so `Chart` view stays uncluttered and calm.
3. **Pattern Discovery & Statistical Analysis *(Post-MVP — Deferred to Phase 5)*:**
   - **Deferral Policy:** Automated multi-day fatigue trend analytics, crash-detection formulas, and Day `0..+3` trigger/recovery lag correlations are explicitly **not part of the MVP**. Exact analytical definitions will be finalized in a dedicated design pass before Phase 5 once real-world personal data has been collected and reviewed (including physical paper analysis via Phase 4's Printable A4 Weekly PDF Export, plus SQL/JSON exploration via Google Antigravity).
   - **Provisional Phase 5 Scope (to be refined against real data):**
     - **Multi-Day Fatigue Trend Charts (`/patterns`):** Daily average, peak (max), and minimum fatigue plotted over selectable multi-day windows (`7d`, `30d`, `90d`, or custom date range) alongside rolling baselines and high-fatigue/crash-day highlights with day-level context factor annotations (complementing Phase 3.1's single-day intra-day chart on `/timeline`), plus an optional time-of-day profile derived from check-in timestamps (`occurred_at`).
     - **Immediate Shift & Expectation-vs-Reality Comparisons:** Comparing each activity's expected outcome (`draining` | `restorative` | `neutral`) against both immediate observed fatigue change (`end_fatigue_level - start_fatigue_level` when both check-ins exist) and delayed Day `0..+3` fatigue outcomes to highlight unexpected drains or recoveries.
     - **Crash & Trigger Analysis (Immediate & Delayed Lag):** Combining configurable absolute fatigue thresholds and relative baseline spikes, paired with recurring-activity and category-level lag summaries (`Day 0` through `Day +3`, leveraging the `category` snapshot captured on `activity_logs`) displaying sample sizes (`n`), small-sample guardrails (`n < 3`), and confounder filtering to optionally exclude days flagged with specific daily context factors (e.g., exclude illness days from activity-lag calculations).
     - *Deferred Analytical Design Decisions (to resolve before Phase 5):* Exact rolling baseline window semantics (calendar days vs. logged days), apples-to-apples spike comparisons (`avg` vs. rolling `avg`, `max` vs. rolling `max`), canonical template/ad-hoc activity grouping & same-day deduplication, restorative metric framing (e.g., `D+1 − D+0` recovery shift vs. non-activity baseline to avoid reverse-causality confounding), and confounder-exclusion window semantics (whether excluding a daily factor like illness filters only activity day `D` or also outcome days `D..D+3`).

### FR-6: One-Way Data Export (JSON, CSV & Printable A4 PDF) & User Settings
1. **UI & API Export (One-Way Only):** One-click export of personal data in:
   - **JSON *(Phase 3)*:** Complete structured snapshot of activity templates, daily factor templates, check-ins, activity logs (including `timesAreEstimated`), daily context entries, events, and settings for portability and ad-hoc AI analysis — **read-only export; JSON import is explicitly out of scope**.
   - **CSV *(Phase 3)*:** Clean tabular downloads suitable for spreadsheets or external scripts, including `daily_context_entries` and `times_are_estimated` on `activity_logs`.
   - **Printable A4 Weekly PDF Report *(Phase 4 — Pre-Analytics)*:** Backend-generated, print-ready **A4-only** (`210mm × 297mm`) PDF export designed specifically to be printed onto physical A4 paper for manual pattern analysis before Phase 5 automated analytics are built. The user selects a **start date** (anchored to its `en-NZ` Monday-start week) and a **number of weeks**, downloading a single combined `.pdf` file with each week cleanly separated onto dedicated A4 page(s). *(Concrete page layout and included summary details are intentionally provisional and expected to evolve iteratively once printed in real-world use — see [UI & User Flows](ui-flows.md).)*
   - Full database backup and restore uses PostgreSQL `pg_dump` / `pg_restore` (`scripts/backup-db.ps1` and `scripts/restore-db.ps1`), not JSON import.
2. **Configurable Preferences:**
   - Theme preference (`light` default | `dark`) *(MVP — Phase 3)*
   - Analytical crash-detection preferences (e.g., `crashFatigueThreshold`, `crashSpikeDelta`, `baselineWindowDays`) *(deferred to Phase 5 — added to `user_settings` via a Phase 5 migration once analytical formulas are finalized)*
   - *(Note: Timezone `Pacific/Auckland` and locale `en-NZ` are fixed application-wide per NFR-12 and are not user-configurable; Settings may display them read-only for reference.)*

### FR-7: Dedicated Logging-Only Default Screen & Separate Today Review Screen
1. **Default Landing Screen (`/`, Log):**
   - Opening the application lands directly on a calm, distraction-free **Log** screen containing **only** quick logging controls:
     - **Quick Fatigue Check-In** (FR-1)
     - **Quick Activity Logging** — both instant completed logging and **Start Activity** (FR-3)
     - **Active In-Progress Activity Card** (shown only while an activity is in progress, allowing the user to **Finish** or **Discard** it)
     - **Compact Daily Context Quick-Add** (collapsed by default to preserve visual quiet; expands inline to log a day-level non-activity factor/note or copy yesterday's factors per FR-8)
   - To minimize cognitive load on high-fatigue days, the default screen MUST NOT display today's log feed, upcoming events, post-event conversion banners, chronological data-check warnings, charts, or summary dashboards.
2. **Separate Today Review Screen (`/today`, Today):**
   - The **Today** screen remains accessible from the persistent navigation sidebar as a **review-only daily view** displaying:
     - Today's day-level **Daily Context** factors/notes (with inline add/edit/delete per FR-8)
     - Today's chronological log feed (fatigue check-ins with subtle linked-activity tags, and completed activities showing expected outcome + start→end fatigue summary + estimated-time cue when set, with edit/delete actions)
     - **Coming Up** preview (upcoming events over the next 7 days)
     - Gentle post-event conversion prompts for past upcoming events (FR-4)
   - Primary quick check-in and activity logging lives on the default **Log** screen (`/`).

### FR-8: Daily Context Tracking (Non-Activity Factors & Notes)
1. **Day-Level Non-Activity Scope (Strictly Single-Day):**
   - Users can record non-activity contextual information that applies to a specific New Zealand calendar day (`entry_date` in `Pacific/Auckland`, supporting retroactive entry)—such as illness, high stress, migraine, weather shifts, or medication changes—distinct from logged activities.
   - Like upcoming events (FR-4) and logged activities (FR-3), every daily context entry is strictly a **single New Zealand calendar day** (`entry_date`). Multi-day date ranges are not supported; ongoing conditions (e.g., a 3-day cold) are logged as separate single-day entries.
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
   - **Exports & AI Access:** Included in JSON exports, CSV exports (`daily_context_entries`), Printable A4 Weekly PDF exports (Phase 4), `v_unified_timeline`, and direct `fatigue_readonly` SQL queries.
   - **Phase 5 Pattern Discovery:** Surfaced as day annotations on trend charts and supported as confounder filters (e.g., excluding `"Illness"` days) in Day `0..+3` activity-lag analysis once Phase 5 analytics are finalized.

### FR-9: Chronological Data Checker Page *(Phase 1.6)*
1. **Dedicated Top-Level Screen (`/data-check`):**
   - Accessible directly from the persistent left navigation sidebar (never surfacing warning banners on the distraction-free `/` Log screen per FR-7).
   - Designed to help the user catch and repair out-of-order timestamps, dates, or linked check-ins introduced during retroactive logging or back-to-back activity entry.
2. **Chronological Anomaly Detection:**
   - Highlights records that are not in chronological order across a selectable date range (or all dates), focusing primarily on:
     - **Out-of-order activity ↔ linked check-in relationships:** e.g., an activity's starting fatigue check-in occurring *after* its ending fatigue check-in (by `entry_date` or same-day `occurred_at`), a linked start or end check-in whose `entry_date` differs from the activity's `activity_date`, or a linked check-in whose same-day `occurred_at` conflicts with the activity's `started_at` / `ended_at`.
     - **Overlapping completed activities:** Completed activities on the same day whose `started_at..ended_at` intervals overlap.
     - **Internal date/time inconsistencies:** Completed activities whose `started_at` or `ended_at` falls on a different `Pacific/Auckland` calendar date than `activity_date` (e.g., legacy or accidental midnight crossing), and timed fatigue check-ins whose `occurred_at` falls on a different `Pacific/Auckland` calendar date than `entry_date`.
   - Clearly notes when a flagged activity's timestamps are marked as estimates (`times_are_estimated = true`).
3. **Inline Remediation (Edit in Place):**
   - Each flagged item provides a direct **Edit** action opening the existing activity or fatigue check-in edit modal right on `/data-check` so dates, start/end times, estimated-time toggles, or linked check-ins can be corrected immediately and re-checked in place.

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
| **NFR-11** | **Automated E2E Verification (Playwright)** | The application must include a containerized Playwright end-to-end test suite (Chromium desktop `1920×1080`) running against an isolated, ephemeral Docker Compose test stack (never touching the user's live data volume). The suite must cover core user journeys, strict runtime hygiene (zero uncaught console/page errors or unexpected 4xx/5xx responses), and—in Phase 5 once analytics are finalized—end-to-end UI analytics verification, executed by Antigravity on a tiered cadence (targeted during work, full suite before finishing features/phases or on request). |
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
- **Midnight-crossing activities, multi-day upcoming events, or multi-day daily context spans:** Logged activities (`activity_date`), upcoming events (`event_date`), and daily context entries (`entry_date`) are strictly single-day records in `Pacific/Auckland`. Activities crossing midnight are **not supported**; any activity, event, or ongoing condition crossing midnight / a calendar day boundary must be split and logged as separate per-day entries (with a "Copy from yesterday" shortcut for daily context per FR-8).
- **Non-A4 print paper sizes:** Printable PDF exports (FR-6) strictly target **A4 paper** (`210mm × 297mm`); US Letter and configurable print page sizes are out of scope.
- External calendar integrations (Google Calendar / Outlook sync)
- Wearable/biometric integrations (Garmin, Apple Health, Oura)
- Medical diagnosis or automated clinical recommendations (the tool surfaces personal correlations and trends only)
