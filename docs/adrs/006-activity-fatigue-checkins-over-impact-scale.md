# ADR-006: Linked Fatigue Check-Ins and Expected Outcome Replacing the 1–5 Activity Impact Scale

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [ADR-002](002-postgres-drizzle-and-sql-views.md) (replaces the `impact_level` 1–5 constraint on `activity_logs` with linked `fatigue_entries` references and a two-stage migration path)

## Context

After real-world daily use of Phase 1, the `1–5` subjective Drain / Recovery impact rating on `activity_logs` (and corresponding `default_impact` on `activity_templates` and `expected_impact` on `upcoming_events`) proved unintuitive to estimate directly. Estimating an abstract `1–5` score for how draining or restorative an activity was added cognitive friction and did not naturally align with the `1–10` fatigue scale already used for check-ins.

At the same time:
- Assessing **current fatigue (`1–10`)** before and after an activity is intuitive and directly comparable across the whole day.
- When activities are performed back to back (or right after a standalone check-in), forcing a fresh starting check-in on every activity would create redundant double check-ins.
- Categorizing an activity's **expected outcome** (`draining`, `restorative`, or `neutral`) remains valuable — not as a ground-truth measurement, but as a baseline expectation that can highlight discrepancies when observed fatigue moves differently than expected.
- Real personal Phase 1 logs already exist in the live `fatigue_pgdata` volume without linked ending fatigue check-ins, so the schema transition must preserve existing history while providing a guided way to backfill legacy rows.

## Decision

1. **Remove the `1–5` Impact Scale Everywhere:**
   - Drop `activity_logs.impact_level`, `activity_templates.default_impact`, and `upcoming_events.expected_impact`.
   - Standardize all subjective energy measurement on the single `1–10` fatigue check-in scale (`fatigue_entries.fatigue_level`).

2. **Link Activities to First-Class `fatigue_entries` Rows (Optional Start, Mandatory End):**
   - Add `start_fatigue_entry_id UUID NULL REFERENCES fatigue_entries(id) ON DELETE SET NULL` and `end_fatigue_entry_id UUID NULL REFERENCES fatigue_entries(id) ON DELETE RESTRICT` to `activity_logs`.
   - Every completed activity has an **optional starting fatigue check-in** and a **mandatory ending fatigue check-in**.
   - Wherever an activity accepts a starting or ending fatigue check-in (instant log, start, finish, edit, event conversion, or migration backfill), the user can **either create a new `fatigue_entries` row inline** (atomically within the same DB transaction, including optional `is_crash_flare` and `notes`) **or attach an existing check-in** (e.g., from the same day or the preceding activity's ending check-in).
   - Check-ins may be shared across back-to-back activities (for example, Activity 1's `end_fatigue_entry_id` can also be attached as Activity 2's `start_fatigue_entry_id`, or Activity 2 may leave `start_fatigue_entry_id` empty). A single activity cannot link the exact same `fatigue_entries` row as both its start and end check-in (`start_fatigue_entry_id IS DISTINCT FROM end_fatigue_entry_id`).

3. **Keep `kind` as Expected Outcome (`draining` | `restorative` | `neutral`):**
   - Expand `kind` on `activity_templates`, `activity_logs`, and `upcoming_events` to `('draining', 'restorative', 'neutral')`.
   - Reframe `kind` in UI and analytics as **expected outcome** rather than measured impact, enabling discrepancy comparisons against observed start→end fatigue shifts and delayed Day +1..+3 crashes.

4. **Deletion, Discard, and Undo Semantics:**
   - **Discard in-progress activity** or **normal delete of a completed activity:** Keeps linked `fatigue_entries` rows intact as standalone check-ins, because they still accurately record how the user felt at that moment.
   - **1-click Undo toast immediately after logging/finishing an activity:** Deletes the activity *and* removes only the brand-new `fatigue_entries` rows created by that specific save (never deleting any pre-existing check-in that was merely attached).
   - **Direct deletion of a `fatigue_entries` row:** Blocked (`409 Conflict` + DB `ON DELETE RESTRICT`) while referenced as any activity's mandatory `end_fatigue_entry_id` (displaying a calm message naming the activity so the user can edit/reassign or delete the activity first). Deleting a check-in referenced only as an optional `start_fatigue_entry_id` is allowed and cleanly unlinks it (`ON DELETE SET NULL`).

5. **Two-Stage Live Data Migration Path (Preserving Existing Phase 1 Logs):**
   - **Stage 1 (Phase 1.5):** Drop `impact_level` / `default_impact`, add `start_fatigue_entry_id` and `end_fatigue_entry_id`, and allow `end_fatigue_entry_id IS NULL` on pre-existing completed rows at the DB constraint level while **strictly enforcing** a mandatory ending check-in in API validation and UI for all new completed logs, finishes, and event conversions (and disallowing clearing `end_fatigue_entry_id` on already-compliant completed logs). Provide a dedicated **Activity Migration** screen listing all non-compliant completed logs (`end_fatigue_entry_id IS NULL`) so the user can attach an existing check-in from that day or create a new check-in for each one.
   - **Stage 2 (Post-Migration Hardening):** Once all legacy Phase 1 rows have been migrated (`COUNT(*) WHERE status = 'completed' AND end_fatigue_entry_id IS NULL = 0`), apply a follow-up Drizzle migration tightening `chk_activity_logs_status_fields` to strictly enforce `end_fatigue_entry_id IS NOT NULL` on all completed rows at the database level and retire the temporary migration screen.

## Alternatives Considered

### 1. Store `start_fatigue_level` and `end_fatigue_level` as Separate Columns Directly on `activity_logs`
- **Pros:** Simpler foreign-key lifecycle; deleting an activity or check-in has no cross-table interaction.
- **Cons:** Splits the user's daily fatigue trajectory across two tables, risks double-logging when an activity happens right after a standalone check-in or back to back with another activity, and forces every daily summary, timeline, and trend query to reconcile or union separate fatigue sources.

### 2. Hide Activity-Linked Check-Ins from Today & Timeline Feeds
- **Pros:** Fewer rows in the chronological feed.
- **Cons:** Obscures the continuous fatigue check-in stream (especially when a standalone or prior-activity check-in is shared as the next activity's start check-in) and creates two different places to inspect or edit check-ins. Showing the start→end summary on the activity card *and* keeping check-ins visible in the chronological feed with a subtle linked-activity tag keeps both views transparent.

### 3. Wipe Existing Phase 1 Activity Logs to Enforce `NOT NULL` Immediately
- **Pros:** Single-stage migration with no temporary migration screen.
- **Cons:** Discards real personal logs already recorded during Phase 1 usage.

## Consequences

- **Positive:** Eliminates the unintuitive `1–5` rating across the entire application; unifies all fatigue ratings on the `1–10` check-in scale; prevents redundant back-to-back check-ins via optional start check-in + attach-existing support; preserves expectation-vs-reality comparisons via `kind` (`draining | restorative | neutral`); safeguards existing personal Phase 1 logs with a clean migration path.
- **Trade-off:** Introduces transactional creation/linking between `activity_logs` and `fatigue_entries`, `ON DELETE RESTRICT` error handling for ending check-ins, and a temporary two-stage constraint/migration screen until legacy Phase 1 logs are backfilled.
