# Phase 1 Completion Report — Core Daily Logging (MVP)

- **Date Completed:** 2026-12-31
- **Status:** Complete (all exit criteria verified)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Next Phase:** Phase 2 (MVP) — Strictly Single-Day Upcoming Events & Post-Event Conversion

---

## 1. Executive Summary

Phase 1 delivered the full **Core Daily Logging** experience for Fatigue Manager across the entire TypeScript monorepo (`@fatigue/shared`, `@fatigue/api`, `@fatigue/web`), PostgreSQL 18 schema, and containerized Playwright E2E harness. Users can now record daily fatigue check-ins (2-click flow with 1-click Undo toast and retroactive dating), maintain draining & restorative activity templates, log completed activities or start/finish/discard a single calm in-progress activity (with no ticking clock), manage reusable daily factors and single-day non-activity context (including idempotent "Copy from yesterday"), and review/edit/delete today's logs on `/today`.

In addition, the dedicated operational backup & restore guide (`docs/database-backup.md`) was authored, linked from `README.md`, `AGENTS.md`, and `docs/usage-guide.md`, and verified end-to-end against the Phase 1 database schema.

---

## 2. Deliverables Implemented

### 2.1 Shared Contracts & NZ Helpers (`packages/shared`)
- `packages/shared/src/schemas/activity.ts` — Zod schemas for `ActivityTemplate`, `ActivityLog`, `CreateActivityLogSchema` (with cross-field template/ad-hoc and `endedAt >= startedAt` time-order validation), `StartActivityLogSchema`, `FinishActivityLogSchema`, `UpdateActivityLogSchema`, and `InProgressActivityResponseSchema`
- `packages/shared/src/schemas/dailyContext.ts` — Zod schemas for `DailyFactorTemplate`, `DailyContextEntry`, `CopyDailyContextInputSchema`, and `CopyDailyContextResponseSchema`
- `packages/shared/src/schemas/fatigue.ts` & `common.ts` — Query/response schemas (`ListFatigueEntriesQuerySchema`, `FatigueEntriesResponseSchema`, `BooleanQueryParamSchema`)
- `packages/shared/src/utils/dates.ts` & `locale.ts` — `computeDurationMinutes`, DST-safe two-pass `Pacific/Auckland` wall-clock conversions (`nzDateAndTimeToIso`, `isoToNzDateAndTime`), `formatDateShort`, and `formatStartedAtLabel`
- Expanded unit tests in `nz-dates.test.ts` and `schemas.test.ts` (15/15 passing)

### 2.2 PostgreSQL 18 Schema & Drizzle Migration (`apps/api/src/db`)
- `apps/api/src/db/schema.ts` — Drizzle definitions for `activity_templates`, `activity_logs`, `daily_factor_templates`, and `daily_context_entries` (all `DATE` columns string-typed via `mode: 'string'`)
- `apps/api/src/db/migrations/0001_phase1_core_logging.sql` (+ `meta/_journal.json`) — Creates all 4 Phase 1 tables, check constraints (`chk_activity_logs_status_fields`, `chk_activity_logs_time_order`, etc.), partial unique indexes (`uq_activity_templates_active_name`, `uq_activity_logs_single_in_progress`, `uq_activity_logs_source_event`, `uq_daily_factor_templates_active_name`), and `set_updated_at()` `BEFORE UPDATE` triggers
- `apps/api/src/db/migrate.ts` — Added a PostgreSQL session advisory lock (`pg_advisory_lock`) around view-drop → Drizzle migrate → `views.sql` to make concurrent startup/test invocations serialization-safe

### 2.3 Fastify REST API (`apps/api/src`)
- `apps/api/src/routes/fatigue.ts` — `GET / POST / PATCH / DELETE /api/v1/fatigue-entries` (preserving `recorded_at` audit timestamp across retroactive entries and edits)
- `apps/api/src/routes/activityTemplates.ts` — `GET / POST / PATCH / archive / restore /api/v1/activity-templates` with `409 Conflict` handling on normalized `(lower(trim(name)), kind)` active collisions
- `apps/api/src/routes/activityLogs.ts` — `GET / POST / PATCH / DELETE /api/v1/activity-logs`, `GET /in-progress` (`200 { activity: null }` when empty), `POST /start` (`409 ACTIVE_ACTIVITY_EXISTS`), and `POST /:id/finish` (editable `startedAt`/`endedAt`, auto-calculated duration, polarity-override `activity_template_id` clearing, and `PATCH` duration recalculation)
- `apps/api/src/routes/dailyFactorTemplates.ts` — `GET / POST / PATCH / archive / restore /api/v1/daily-factor-templates` with `409 Conflict` handling
- `apps/api/src/routes/dailyContext.ts` — `GET / POST / PATCH / DELETE /api/v1/daily-context` and transactional idempotent `POST /api/v1/daily-context/copy-from-previous-day` deduplicating across both `factor_template_id` and `lower(trim(label))`
- `apps/api/src/db/serializers.ts` & `apps/api/src/utils/errors.ts` — Typed row serializers and Drizzle/PG `23505` error extraction
- `apps/api/src/test/integration/phase1.integration.test.ts` — Full DB-backed Fastify `.inject()` integration suite (6 comprehensive test groups + 8 Phase 0 tests = 14/14 passing)

### 2.4 Interactive Web UI (`apps/web/src`)
- `apps/web/src/api/client.ts` & `hooks.ts` — Typed `apiRequest` client, `ApiClientError`, and TanStack Query hooks with cross-view cache invalidation
- `apps/web/src/components/ToastProvider.tsx` — Calm notification toast with **1-click Undo** action
- `apps/web/src/components/Sidebar.tsx` — Quiet in-progress dot indicator beside **Log** when an activity is running
- Default logging-only `/` screen (`LogPage.tsx`, `InProgressActivityCard.tsx`, `FinishActivityModal.tsx`, `QuickFatigueCard.tsx`, `QuickActivityCard.tsx`, `DailyContextQuickAdd.tsx`) strictly adhering to FR-7 (zero log feeds, upcoming events, or banners; calm `"Started HH:mm"` display with no ticking clock; forgotten-activity cue + `"Use typical duration"` shortcut; collapsed-by-default Daily Context quick-add with `"Copy from yesterday"`)
- Review-only `/today` screen (`TodayPage.tsx`) — Today's day-level Daily Context pills (add/edit/delete/copy) and Today's completed chronological log feed with inline edit/delete and ADR-002 audit-timestamp handling
- `/library` screen (`LibraryEventsPage.tsx`, `ActivityLibraryTab.tsx`, `DailyFactorsTab.tsx`) — Full CRUD, filtering, archive/restore, and inline `409 Conflict` feedback
- Calm light/dark semantic CSS tokens in `apps/web/src/styles/index.css`

### 2.5 Containerized Playwright E2E, Backup Script & Documentation
- `tests/e2e/specs/02-fatigue-checkins.spec.ts`, `03-activities-and-library.spec.ts`, `04-daily-context.spec.ts` (10/10 total E2E tests passing across `01`–`04` with strict runtime hygiene)
- `docs/database-backup.md` — Dedicated operational backup & restore guide linked from `README.md`, `AGENTS.md`, and `docs/usage-guide.md`
- `scripts/restore-db.ps1` — Updated post-restore `fatigue_readonly` verification query to verify row counts across all 6 Phase 1 tables

---

## 3. Deviations & Engineering Notes

| # | Area | Detail | Rationale |
|---|---|---|---|
| **1** | **Sequential Integration Test Execution & Migration Lock** | Added `--fileParallelism=false` to `apps/api` `test:integration` and a PostgreSQL `pg_advisory_lock` inside `runMigrations()`. | Vitest defaults to running test files concurrently; parallel integration files both called `runMigrations()` and truncated tables on `fatigue_manager_test` simultaneously, causing a `pg_type_typname_nsp_index` race on `drizzle.__drizzle_migrations`. |
| **2** | **Playwright `runtimeHygiene.allowStatus()`** | Extended `allowStatus(status)` in `tests/e2e/fixtures/test.ts` to also permit Chromium's automatic `Failed to load resource: the server responded with a status of <status>` console error. | Chromium emits a console error whenever a `fetch()` receives an HTTP `409` response even when the app handles the `409` gracefully; allowing the status in one call keeps negative conflict tests clean while maintaining strict hygiene for all other console/network errors. |
| **3** | **Collection Response Envelope** | Standardized Phase 1 list endpoints (`GET /fatigue-entries`, `/activity-templates`, `/activity-logs`, `/daily-factor-templates`, `/daily-context`) on `{ items: T[] }`. | Keeps REST JSON responses extensible and consistent across OpenAPI schemas while preserving `{ activity: ActivityLog | null }` and `{ copied, skippedCount }` verbatim. |

---

## 4. Verification Summary

| Verification Gate | Command / Check | Result |
|---|---|---|
| Lint & Formatting | `pnpm lint` (`eslint . && prettier --check .`) | **Passed** |
| Strict TypeScript | `pnpm typecheck` (`@fatigue/shared`, `@fatigue/api`, `@fatigue/web`) | **Passed** |
| Production Build | `pnpm build` (`@fatigue/shared`, `@fatigue/api`, `@fatigue/web`) | **Passed** |
| Unit Tests (No DB) | `pnpm test:unit` | **Passed** (20/20: shared 15, api 2, web 3) |
| Integration Tests (Ephemeral PG 18) | `pnpm test:integration` (`127.0.0.1:5433/fatigue_manager_test`) | **Passed** (14/14: phase0 8, phase1 6) |
| Containerized Playwright E2E | `pnpm test:e2e` (fresh `--build` against isolated `fatigue-e2e`) | **Passed** (10/10 across `01`–`04`, zero console/page/network errors) |
| Daily-Use Stack (`127.0.0.1:8080`) | `docker compose up --build -d --wait` + `/api/v1/health` | **Passed** (`{"status":"ok","db":"connected"}`) |
| Backup & Restore Round Trip (`docs/database-backup.md`) | `scripts/backup-db.ps1` → `pg_restore --list` → `scripts/restore-db.ps1` → `/api/v1/health` | **Passed** (23,688-byte custom `.dump`, all 6 Phase 1 tables listed & verified via `fatigue_readonly`, post-restore health `200`) |
