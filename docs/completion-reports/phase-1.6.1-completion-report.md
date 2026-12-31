# Phase 1.6.1 Completion Report — Removal of Time-of-Day Buckets and Crash / PEM Flare Data

- **Date Completed:** 2027-01-01
- **Status:** Complete (all verification gates passed; backed up and deployed to daily production stack; changes left uncommitted in working tree per workflow rules)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Prior Report:** [Phase 1.6 Completion Report](phase-1.6-completion-report.md)
- **Next Phase:** Phase 2 (MVP) — Strictly Single-Day Upcoming Events & Post-Event Conversion

---

## 1. Executive Summary

Phase 1.6.1 simplified daily logging ergonomics and the PostgreSQL schema based on real-world usage by permanently removing two fields that added input friction without providing value:

1. **Removed Time-of-Day Buckets (`morning` / `afternoon` / `evening` / `night`):** Dropped `fatigue_entries.time_of_day` and `activity_logs.time_of_day` (plus their check constraints), removed `TimeOfDay` / `deriveTimeOfDay()` from `@fatigue/shared`, simplified `occurredAt` defaulting on check-ins and inline activity check-ins, and removed all time-of-day selectors, display labels, and time-of-day mismatch checks (`activity_time_of_day_mismatch`, `fatigue_time_of_day_mismatch`). Timestamps (`occurred_at`, `started_at`, `ended_at`) are sufficient and time of day can be inferred directly from timestamps in `Pacific/Auckland` if ever needed.
2. **Removed Crash / PEM Flare Data & Inputs (`is_crash_flare`):** Dropped `fatigue_entries.is_crash_flare` and partial index `idx_fatigue_entries_crash`, removed `isCrashFlare` and `crashOnly` from shared Zod schemas, API routes, serializers, and query hooks, removed all Crash / PEM checkboxes and badges across the UI, and renamed the shared validation/alert CSS custom properties (`--accent-crash` / `--accent-crash-soft`) to `--accent-error` / `--accent-error-soft`.
3. **Defaulted Activity Input to `Start Now` on the Left (`/`):** Swapped the segmented mode toggle in `QuickActivityCard` from `Log Completed | Start Now` to `Start Now | Log Completed` and changed the default selection to `Start Now` so starting an activity takes one fewer click on the Log screen.

---

## 2. Deliverables Implemented

### 2.1 Shared Contracts & Utilities (`packages/shared`)
- `packages/shared/src/enums.ts` — Removed `TIME_OF_DAY_VALUES`, `TimeOfDaySchema`, and `TimeOfDay`.
- `packages/shared/src/utils/timeOfDay.ts` *(deleted)* & `packages/shared/src/index.ts` — Removed unused `deriveTimeOfDay()` helper and its export.
- `packages/shared/src/schemas/fatigue.ts` — Removed `timeOfDay` and `isCrashFlare` from `LinkedFatigueSummarySchema`, `FatigueEntrySchema`, `CreateFatigueEntrySchema`, and `UpdateFatigueEntrySchema`; removed `crashOnly` from `ListFatigueEntriesQuerySchema`.
- `packages/shared/src/schemas/activity.ts` — Removed `isCrashFlare` and `timeOfDay` from `NewActivityCheckInInputSchema`; removed `timeOfDay` from `ActivityLogSchema`, `CreateActivityLogSchema`, `FinishActivityLogSchema`, and `UpdateActivityLogSchema`.
- `packages/shared/src/schemas/dataChecks.ts` — Removed `activity_time_of_day_mismatch` and `fatigue_time_of_day_mismatch` from `CHRONOLOGY_ISSUE_CODE_VALUES` (leaving 6 date/timestamp error checks).

### 2.2 PostgreSQL 18 Migration & Drizzle Schema (`apps/api/src/db`)
- `apps/api/src/db/migrations/0006_remove_time_of_day_and_crash_flare.sql` (+ `meta/_journal.json` `idx: 6`) — Drops `idx_fatigue_entries_crash`, `chk_fatigue_entries_time_of_day`, `fatigue_entries.time_of_day`, `fatigue_entries.is_crash_flare`, `chk_activity_logs_time_of_day`, and `activity_logs.time_of_day`.
- `apps/api/src/db/schema.ts` & `apps/api/src/db/serializers.ts` — Removed the dropped columns, constraints, index, and serializer fields.

### 2.3 Backend API & Chronology Service (`apps/api`)
- `apps/api/src/routes/fatigue.ts` — Removed `crashOnly` filtering and `timeOfDay` / `isCrashFlare` handling; simplified `occurredAt` defaulting on `POST /api/v1/fatigue-entries` (explicit non-null validated on `entryDate`, explicit `null` kept untimed, omitted defaults to `now()` on today's NZ date and `null` on prior-day entries).
- `apps/api/src/services/activityCheckIns.ts` & `apps/api/src/routes/activityLogs.ts` — Removed all `timeOfDay` and `isCrashFlare` handling across `POST /`, `POST /start`, `POST /:id/finish`, and `PATCH /:id`; simplified `resolveFallbackOccurredAt` to anchor to `startedAt`/`endedAt`, or `now()` for untimed same-day activities and `null` for untimed prior-day activities.
- `apps/api/src/services/chronologyCheck.ts` — Removed `timeOfDay` ranking, formatting, and the two `*_time_of_day_mismatch` rules; evaluated `start_checkin_after_end_checkin` and `checkin_time_conflicts_with_activity` strictly from `entryDate` and valid same-day `occurredAt` timestamps.

### 2.4 Web Frontend (`apps/web`)
- `apps/web/src/api/hooks.ts` — Removed `crashOnly` from `queryKeys.fatigueEntries` and `useFatigueEntries`.
- `apps/web/src/components/QuickFatigueCard.tsx` — Removed `Crash / PEM flare` checkbox and `Time of day` dropdown; simplified date disclosure to `Date: Today` (or `Date: <date> · HH:mm`) with a 2-column date/time grid.
- `apps/web/src/components/EditFatigueModal.tsx` — Removed `Time of day` dropdown and `Crash / PEM flare` checkbox.
- `apps/web/src/components/ActivityCheckInPicker.tsx` — Removed `Crash / PEM flare` checkbox and existing-entry `Crash` badge; untimed check-ins display `Untimed`.
- `apps/web/src/components/QuickActivityCard.tsx` & `EditActivityModal.tsx` — Removed `Time of day` selects; aligned Date, Start time, and End time into a 3-column row in `EditActivityModal` (matching `FinishActivityModal`); set `Start Now` as the default mode in `QuickActivityCard` and swapped the segmented toggle order to `Start Now | Log Completed`.
- `apps/web/src/components/InProgressActivityCard.tsx` — Removed `Crash / PEM` badge on `startFatigue`.
- `apps/web/src/pages/TodayPage.tsx` — Removed time-of-day ordering fallback, `({timeOfDay})` suffixes, and `Crash / PEM` pills; untimed check-ins and activities display `—`.
- `apps/web/src/pages/DataCheckPage.tsx` — Removed time-of-day suffixes from check-in metadata and replaced the `'Time-of-day check'` badge fallback with `'Warning'`.
- `apps/web/src/styles/index.css` & form/page components (`QuickFatigueCard`, `EditFatigueModal`, `QuickActivityCard`, `EditActivityModal`, `FinishActivityModal`, `ActivityLibraryTab`, `DailyContextQuickAdd`, `DailyFactorsTab`, `TodayPage`, `DataCheckPage`) — Renamed `--accent-crash` / `--accent-crash-soft` to `--accent-error` / `--accent-error-soft` with identical color values.

### 2.5 Automated Tests & Living Documentation
- **Unit tests:** Updated `packages/shared/src/schemas/__tests__/schemas.test.ts` (negative assertions confirming removed fields/codes), `packages/shared/src/utils/__tests__/nz-dates.test.ts`, `apps/api/src/test/unit/chronologyCheck.test.ts`, and `apps/web/src/__tests__/App.test.tsx` (including assertions that `Start Now` is the default mode and rendered left of `Log Completed`).
- **Integration tests:** Updated `apps/api/src/test/integration/phase0.integration.test.ts`, `phase1.integration.test.ts`, and `phase16.integration.test.ts` (including PostgreSQL `information_schema.columns` / `pg_indexes` assertions verifying migration `0006` dropped `time_of_day`, `is_crash_flare`, and `idx_fatigue_entries_crash` while preserving `fatigue_readonly` grants).
- **Playwright E2E tests:** Updated `tests/e2e/specs/02-fatigue-checkins.spec.ts`, `03-activities-and-library.spec.ts`, and `05-data-check.spec.ts` to verify absence of removed inputs/badges, untimed `—` display, timestamp-based chronology detection/repair on `/data-check`, and `Start Now` default selection & left-hand toggle placement on `/`.
- **Living docs:** Updated `docs/requirements.md`, `docs/data-model.md`, `docs/api-and-ai-access.md`, `docs/ui-flows.md` (including the `Start Now | Log Completed` wireframe and flow wording), `docs/architecture.md`, `docs/project-scaffolding.md`, and `docs/testing-and-e2e.md`.

---

## 3. Verification Evidence

All automated verification ran strictly against the isolated ephemeral `fatigue-e2e` stack (never touching `fatigue_pgdata` or `127.0.0.1:8080`, per NFR-13), followed by a backed-up live production deployment:

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (`eslint . && prettier --check .`) | **PASS** |
| Unit tests | `pnpm test:unit` | **PASS** — 26/26 (`shared`: 16, `api`: 7, `web`: 3) |
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| API & DB integration tests | `pnpm test:integration` (ephemeral `fatigue_manager_test`) | **PASS** — 20/20 (`phase0`: 8, `phase1`: 7, `phase16`: 5) |
| Containerized Playwright E2E | `pnpm test:e2e` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 15/15 across `01`–`05` (22.8s) |
| Pre-deploy live DB backup | `scripts/backup-db.ps1` | **PASS** — `backups/fatigue_manager_20270101-083537.dump` (29,165 bytes) |
| Live production deploy | `docker compose up --build -d --wait` | **PASS** — `postgres`, `api`, `web` all healthy |
| Live health check | `GET http://127.0.0.1:8080/api/v1/health` | **PASS** — `{"status":"ok","db":"connected"}` |
| Live schema & readonly verification | `scripts/query-readonly.ps1` (`fatigue_readonly`) | **PASS** — `fatigue_entries = 19`, `activity_logs = 16`, `removed_col_count = 0` |

---

## 4. Design Notes & Deviations

- **Intentional column drop with pre-deploy backup:** Migration `0006` permanently drops `fatigue_entries.time_of_day`, `fatigue_entries.is_crash_flare`, and `activity_logs.time_of_day` as explicitly requested by the user (existing rows and timestamps were fully preserved). A pre-deploy custom-format backup (`backups/fatigue_manager_20270101-083537.dump`) was captured before deploying to `fatigue_pgdata`.
- **No dead helper code in `@fatigue/shared`:** `deriveTimeOfDay()` and `TimeOfDay` were deleted rather than kept unused; if Phase 5 analytics later wants a time-of-day profile, it can be derived directly in SQL from `occurred_at AT TIME ZONE 'Pacific/Auckland'`.
- **Accepted ADRs and historical reports preserved:** Existing accepted ADRs (`docs/adrs/001`–`006`) and prior phase completion reports were left intact as historical records while all living specifications in `docs/` were updated to match the current baseline.
