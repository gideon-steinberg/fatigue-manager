# Phase 1.5 Stage 2 Completion Report — DB Constraint Hardening & Migration Retirement

- **Date Completed:** 2026-12-31
- **Status:** Complete (all Stage 2 exit criteria verified; deployed to daily production stack; ready for Phase 2)
- **ADR Reference:** [ADR-006: Linked Fatigue Check-Ins and Expected Outcome Replacing the 1–5 Activity Impact Scale](../adrs/006-activity-fatigue-checkins-over-impact-scale.md)
- **Prior Report:** [Phase 1.5 Stage 1 Completion Report](phase-1.5-stage-1-completion-report.md)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Next Phase:** Phase 2 (MVP) — Strictly Single-Day Upcoming Events & Post-Event Conversion

---

## 1. Executive Summary

Following manual backfill and data verification of all pre-Phase-1.5 completed activity logs in `fatigue_pgdata` (`0` unmigrated completed rows remaining; `0` constraint violations across `11` completed and `1` in-progress activities), Phase 1.5 Stage 2 hardened the PostgreSQL `chk_activity_logs_status_fields` check constraint to strictly require `end_fatigue_entry_id IS NOT NULL` on every completed activity at the database level and retired all temporary Stage 1 migration scaffolding (`/migration`, `needsMigration`, sidebar link, and Today banner).

A fresh custom-format backup (`backups/fatigue_manager_20261231-172623.dump`, 28,101 bytes) was captured prior to deploying Stage 2 to the daily production stack (`fatigue-manager`), and the live database constraint, health endpoint, and row counts were verified post-deploy with zero data loss.

---

## 2. Deliverables Implemented

### 2.1 PostgreSQL 18 Migration & Drizzle Schema (`apps/api/src/db`)
- `apps/api/src/db/migrations/0003_phase15_activity_checkins_stage2.sql` (+ `meta/_journal.json` `idx: 3`) — Runs a fast-fail `DO $$` pre-check verifying `COUNT(*) WHERE status = 'completed' AND end_fatigue_entry_id IS NULL = 0`, then drops and recreates `chk_activity_logs_status_fields` to enforce:
  - `(status = 'completed' AND end_fatigue_entry_id IS NOT NULL)` OR
  - `(status = 'in_progress' AND end_fatigue_entry_id IS NULL AND started_at IS NOT NULL AND ended_at IS NULL AND duration_minutes IS NULL AND source_event_id IS NULL)`.
- `apps/api/src/db/schema.ts` — Updated Drizzle `activityLogs` `chk_activity_logs_status_fields` check definition to match migration `0003`.

### 2.2 Shared Contracts & Backend API (`packages/shared`, `apps/api`)
- `packages/shared/src/schemas/activity.ts` — Removed temporary Stage 1 `needsMigration` query parameter from `ListActivityLogsQuerySchema`.
- `apps/api/src/routes/activityLogs.ts` — Removed the `needsMigration` query filter branch (and unused `isNull` import) from `GET /api/v1/activity-logs` and updated `PATCH /api/v1/activity-logs/:id` OpenAPI summary.

### 2.3 Web UI Retirement (`apps/web`)
- Deleted `apps/web/src/pages/MigrationPage.tsx`.
- `apps/web/src/App.tsx` — Removed `/migration` route (stale `/migration` URLs cleanly redirect to `/`).
- `apps/web/src/api/hooks.ts` — Removed `needsMigration` from `queryKeys.activityLogs` and `useActivityLogs`, and removed `useUnmigratedActivityLogs()`.
- `apps/web/src/components/Sidebar.tsx` — Removed `useUnmigratedActivityLogs()` background query and conditional `Activity Migration` navigation link.
- `apps/web/src/pages/TodayPage.tsx` — Removed `useUnmigratedActivityLogs()`, the temporary `today-migration-banner`, and the fallback `/migration` link on completed activity rows.

### 2.4 Automated Tests & Documentation
- `packages/shared/src/schemas/__tests__/schemas.test.ts` — Asserts `needsMigration` is retired from `ListActivityLogsQuerySchema`.
- `apps/api/src/test/integration/phase1.integration.test.ts` — Replaced Stage 1 backfill test with direct PostgreSQL `23514` constraint enforcement tests for `chk_activity_logs_status_fields` (`completed` with `NULL` end check-in on `INSERT`/`UPDATE`, `in_progress` with non-`NULL` end check-in) and `chk_activity_logs_distinct_fatigue_entries`, plus OpenAPI verification that `needsMigration` is no longer published.
- `tests/e2e/specs/03-activities-and-library.spec.ts` — Replaced Stage 1 `/migration` flow test with Stage 2 retirement verification (`/migration` redirects cleanly to `/` with no migration UI or sidebar link under strict runtime hygiene).
- Updated living documentation (`docs/project-scaffolding.md`, `docs/requirements.md`, `docs/data-model.md`, `docs/api-and-ai-access.md`, `docs/ui-flows.md`, `docs/testing-and-e2e.md`, `docs/usage-guide.md`) and removed the superseded temporary `docs/completion-reports/phase-1.5-stage-2-schema-readiness-report.md`.

---

## 3. Verification Evidence

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (`eslint . && prettier --check .`) | **PASS** |
| Unit tests | `pnpm test:unit` | **PASS** — 21/21 (`shared`: 16, `api`: 2, `web`: 3) |
| API & DB integration tests | `scripts/run-integration.ps1` (ephemeral `fatigue_manager_test`) | **PASS** — 15/15 (Phase 0 + Phase 1 + Phase 1.5 Stage 2 DB `23514` constraints + `fatigue_readonly`) |
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Containerized Playwright E2E | `scripts/run-e2e.ps1` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 12/12 across `01`–`04` (18.6s) |
| Pre-deploy live DB backup | `scripts/backup-db.ps1` | **PASS** — `backups/fatigue_manager_20261231-172623.dump` (28,101 bytes) |
| Live production deploy | `docker compose up --build -d --wait` | **PASS** — `postgres`, `api`, `web` all healthy |
| Live health check | `GET http://127.0.0.1:8080/api/v1/health` | **PASS** — `{"status":"ok","db":"connected"}` |
| Live DB constraint & counts | `scripts/query-readonly.ps1` (`pg_constraint` + `activity_logs`) | **PASS** — `chk_activity_logs_status_fields` enforces `end_fatigue_entry_id IS NOT NULL` on `completed`; `completed = 11` (`0` missing), `in_progress = 1` (`1` expected `NULL`) |

---

## 4. Readiness for Phase 2

Phase 1.5 is fully complete and committed. The database schema (`0000`–`0003`), shared Zod contracts, Fastify API, and React UI are clean and ready for **Phase 2 (MVP): Strictly Single-Day Upcoming Events & Post-Event Conversion** (`upcoming_events`, `POST /api/v1/events/:id/convert` linking optional start and mandatory end fatigue check-ins, `/today` Coming Up + conversion prompts, `/library` Upcoming Events tab, and `05-events-and-conversion.spec.ts`).
