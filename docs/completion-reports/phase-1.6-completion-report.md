# Phase 1.6 Completion Report — Retroactive Activity Ergonomics & Chronological Data Checker

- **Date Completed:** 2026-12-31
- **Status:** Complete (all Phase 1.6 exit criteria verified; deployed to daily production stack; changes left uncommitted in working tree per workflow rules)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Prior Report:** [Phase 1.5 Stage 2 Completion Report](phase-1.5-stage-2-completion-report.md)
- **Next Phase:** Phase 2 (MVP) — Strictly Single-Day Upcoming Events & Post-Event Conversion

---

## 1. Executive Summary

Phase 1.6 upgraded retroactive activity logging ergonomics and added a dedicated, pull-based **Chronological Data Checker** (`/data-check`) while keeping the default **Log** landing screen (`/`) strictly distraction-free (FR-7):

1. **Estimated Start/End Times (`times_are_estimated`):** Added migration `0004_phase16_activity_estimated_times.sql` with `times_are_estimated BOOLEAN NOT NULL DEFAULT false` and check constraint `chk_activity_logs_estimated_times` (`NOT times_are_estimated OR started_at IS NOT NULL`), surfaced the `"Times are an estimate"` toggle wherever start and end times are entered or edited, and rendered calm estimated-time badges (`~HH:mm–HH:mm` + `est.`) across `/today` and `/data-check`.
2. **Strictly Auto-Calculated Same-Day Duration (No Manual Duration Input):** Removed manual duration inputs from `QuickActivityCard`, `FinishActivityModal`, and activity editing (`EditActivityModal`), enforced single-day `Pacific/Auckland` calendar bounds on `startedAt`/`endedAt` across all activity write routes (no midnight-crossing activities per FR-3 & FR-4), computed and previewed `duration_minutes` automatically whenever both timestamps are provided, and persisted `NULL` otherwise (without falling back to `template.defaultDurationMinutes`).
3. **Chronological Data Checker (`/data-check` & `GET /api/v1/data-checks/chronology`):** Added a pure chronological evaluator (`chronologyCheck.ts`) and REST endpoint detecting 7 anomaly codes (inverted linked start/end check-ins, linked check-in date mismatches including out-of-range check-ins, linked check-in time conflicts with activity start/end times, overlapping completed activities, activity timestamp/date mismatches, activity time-of-day mismatches, and standalone same-day fatigue time-of-day mismatches) with careful false-positive guards for retroactive same-day inline logging and touching back-to-back activities. Added the top-level **Data Check** screen (`/data-check`) with range presets, estimated-time context, and reusable inline **Edit** modals (`EditActivityModal`, `EditFatigueModal`) shared with `/today`.

---

## 2. Deliverables Implemented

### 2.1 PostgreSQL 18 Migration & Drizzle Schema (`apps/api/src/db`)
- `apps/api/src/db/migrations/0004_phase16_activity_estimated_times.sql` (+ `meta/_journal.json` `idx: 4`) — Adds `activity_logs.times_are_estimated` (`BOOLEAN NOT NULL DEFAULT false`) and `chk_activity_logs_estimated_times` (`CHECK (NOT "times_are_estimated" OR "started_at" IS NOT NULL)`).
- `apps/api/src/db/schema.ts` & `apps/api/src/db/serializers.ts` — Added `timesAreEstimated` column, check constraint definition, and serializer mapping.

### 2.2 Shared Contracts & Locale Helpers (`packages/shared`)
- `packages/shared/src/utils/locale.ts` — Added `formatActivityTimeRange(startedAt, endedAt, timesAreEstimated)` formatting 24-hour `Pacific/Auckland` time ranges with `~` prefix for estimated times.
- `packages/shared/src/schemas/activity.ts` — Added `timesAreEstimated` across `ActivityLogSchema` and activity write schemas; removed manual `durationMinutes` from `CreateActivityLogSchema`, `FinishActivityLogSchema`, and `UpdateActivityLogSchema`; enforced single-day `Pacific/Auckland` calendar bounds and `timesAreEstimated` timestamp dependency in `superRefine`.
- `packages/shared/src/schemas/dataChecks.ts` (+ `packages/shared/src/index.ts`) — Added `ChronologyIssueCodeSchema`, `ChronologyIssueSeveritySchema`, `ChronologyIssueSchema`, `ChronologyCheckQuerySchema`, and `ChronologyCheckResponseSchema`.

### 2.3 Backend API & Chronology Service (`apps/api`)
- `apps/api/src/routes/activityLogs.ts` — Removed manual `durationMinutes` and `template.defaultDurationMinutes` fallback on `POST /api/v1/activity-logs`; enforced single-day `Pacific/Auckland` bounds on `POST /`, `POST /:id/finish`, and `PATCH /:id`; persisted `timesAreEstimated` across all activity write routes (auto-resetting to `false` when `PATCH` clears `startedAt`).
- `apps/api/src/services/chronologyCheck.ts` — Implemented `evaluateChronologyIssues()` (pure, unit-tested) and `runChronologyCheck()` (DB-backed, fetching out-of-range linked check-ins so `checkin_date_mismatch` is never missed under narrow date filters).
- `apps/api/src/routes/dataChecks.ts` & `apps/api/src/app.ts` — Registered `GET /api/v1/data-checks/chronology` with OpenAPI 3.1 schema publication.

### 2.4 Web Frontend (`apps/web`)
- `apps/web/src/api/hooks.ts` — Added `queryKeys.dataChecks`, `useChronologyCheck()`, and cache invalidation across fatigue and activity mutations.
- `apps/web/src/components/EditActivityModal.tsx` & `apps/web/src/components/EditFatigueModal.tsx` — New reusable edit modals shared between `/today` and `/data-check` (and ready for Phase 3 `/timeline`).
- `apps/web/src/components/QuickActivityCard.tsx` — Removed manual duration input; added live auto-calculated duration preview and `"Times are an estimate"` toggle.
- `apps/web/src/components/FinishActivityModal.tsx` — Consolidated to single-day `Activity date` + `Start time` + `End time` (clamping `"Use typical duration"` to `23:59` same day), removed manual duration override, and added `"Times are an estimate"`.
- `apps/web/src/components/InProgressActivityCard.tsx` — Displays `(est.)` when `timesAreEstimated` is `true`.
- `apps/web/src/pages/TodayPage.tsx` — Displays `formatActivityTimeRange` + `est.` badge on estimated-time activities and delegates editing to `EditActivityModal` and `EditFatigueModal`.
- `apps/web/src/pages/DataCheckPage.tsx`, `apps/web/src/components/Sidebar.tsx`, `apps/web/src/App.tsx` — Added top-level **Data Check** (`/data-check`) route and sidebar item (6 MVP routes total; `/` remains strictly free of banners per FR-7).

### 2.5 Automated Tests
- `packages/shared/src/schemas/__tests__/schemas.test.ts` & `nz-dates.test.ts` — Added Phase 1.6 schema and `formatActivityTimeRange` unit tests.
- `apps/api/src/test/unit/chronologyCheck.test.ts` — Added pure unit tests covering all 7 anomaly codes plus false-positive guards (touching back-to-back activities, same-day retroactive inline check-ins, early-morning `night` bucket).
- `apps/web/src/__tests__/App.test.tsx` — Updated sidebar test to 6 MVP links and asserted `QuickActivityCard` omits manual duration and exposes `"Times are an estimate"`.
- `apps/api/src/test/integration/phase16.integration.test.ts` — Added DB-backed Fastify `.inject()` integration tests covering migration `0004` (`23514` check constraint + `fatigue_readonly` grant), auto-calculated duration, midnight-crossing rejection (`400`), `PATCH` timestamp/estimated-time semantics, OpenAPI publication, and `GET /api/v1/data-checks/chronology` detection + post-edit clearing.
- `tests/e2e/specs/01-smoke-and-shell.spec.ts`, `03-activities-and-library.spec.ts`, and `05-data-check.spec.ts` — Updated shell and activity E2E specs for `/data-check`, no manual duration input, auto-calculated duration, and estimated times, and added full E2E verification for `/data-check` inline remediation and reload persistence.

---

## 3. Verification Evidence

All automated verification ran strictly against the isolated ephemeral `fatigue-e2e` stack (never touching `fatigue_pgdata` or `127.0.0.1:8080`, per NFR-13):

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (`eslint . && prettier --check .`) | **PASS** |
| Unit tests | `pnpm test:unit` | **PASS** — 26/26 (`shared`: 17, `api`: 6, `web`: 3) |
| API & DB integration tests | `scripts/run-integration.ps1` (ephemeral `fatigue_manager_test`) | **PASS** — 18/18 (`phase0`: 8, `phase1`: 7, `phase16`: 3) |
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Containerized Playwright E2E | `scripts/run-e2e.ps1` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 13/13 across `01`–`05` (20.7s) |
| Pre-deploy live DB backup | `scripts/backup-db.ps1` | **PASS** — `backups/fatigue_manager_20261231-184614.dump` (28,068 bytes) |
| Live production deploy | `docker compose up --build -d --wait` | **PASS** — `postgres`, `api`, `web` all healthy |
| Live health & chronology check | `GET http://127.0.0.1:8080/api/v1/health` & `/api/v1/data-checks/chronology` | **PASS** — `{"status":"ok","db":"connected"}`; `0` issues across `11` completed activities & `14` check-ins |
| Live DB constraint & counts | `scripts/query-readonly.ps1` (`pg_constraint` + `activity_logs`) | **PASS** — `chk_activity_logs_estimated_times` active; `completed = 11` (`0` est.), `in_progress = 1` (`0` est.) |

---

## 4. Design Notes & Deviations

- **Legacy row preservation (no retroactive DB check constraints on legacy durations or timestamps):** Single-day NZ calendar bounds and auto-calculated duration (`NULL` without both timestamps) are enforced on all new API writes rather than via a retroactive PostgreSQL check constraint, ensuring zero migration friction on existing `fatigue_pgdata` rows and allowing `/data-check` to surface any legacy timestamp/date mismatches for in-place repair.
- **Live production deploy verified:** A pre-deploy backup (`backups/fatigue_manager_20261231-184614.dump`) was captured before rebuilding the daily production stack (`docker compose up --build -d --wait`). Migration `0004` applied cleanly to `fatigue_pgdata` with zero data loss; all changes remain uncommitted in the working tree per workflow rules.
