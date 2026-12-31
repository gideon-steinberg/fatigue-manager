# Phase 1.5 Stage 1 Completion Report — Activity Linked Fatigue Check-Ins, Expected Outcomes & Legacy Migration

- **Date Completed:** 2026-12-31
- **Status:** Complete (all Stage 1 exit criteria verified; deployed to daily production stack ready for manual live log migration)
- **ADR Reference:** [ADR-006: Linked Fatigue Check-Ins and Expected Outcome Replacing the 1–5 Activity Impact Scale](../adrs/006-activity-fatigue-checkins-over-impact-scale.md)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Next Step:** Manual backfill of the 6 existing Phase 1 completed activity logs via `/migration`, followed by Phase 1.5 Stage 2 DB constraint hardening and retiring `/migration` + `needsMigration`.

---

## 1. Executive Summary

Phase 1.5 Stage 1 replaced the legacy `1–5` activity impact scale across the entire stack (`@fatigue/shared`, PostgreSQL 18 schema, `@fatigue/api`, `@fatigue/web`, Playwright E2E suite, and usage docs) with direct links to first-class `1–10` `fatigue_entries` (optional starting check-in, mandatory ending check-in) and reframed `kind` as **expected outcome** (`draining` | `restorative` | `neutral`).

All existing personal Phase 1 logs in `fatigue_pgdata` were backed up first (`backups/fatigue_manager_20261231-094425.dump`) and migrated cleanly with zero data loss (`6/6` completed Phase 1 logs preserved with `end_fatigue_entry_id IS NULL`), ready for guided backfill via the temporary `/migration` screen.

---

## 2. Deliverables Implemented

### 2.1 Shared Contracts (`packages/shared`)
- `packages/shared/src/enums.ts` — Expanded `ACTIVITY_KIND_VALUES` to `'draining' | 'restorative' | 'neutral'`.
- `packages/shared/src/schemas/fatigue.ts` — Added `LinkedActivityRoleSchema`, `LinkedActivityRefSchema`, `LinkedFatigueSummarySchema`, and `linkedActivities` on `FatigueEntrySchema`.
- `packages/shared/src/schemas/activity.ts` — Removed `ImpactLevelSchema`, `defaultImpact`, and `impactLevel`; added `ActivityCheckInInputSchema` (`mode: 'new' | 'existing'`), `ActivityLogMutationResponseSchema` (`{ activity, createdFatigueEntryIds }`), `startFatigueEntryId`/`endFatigueEntryId` + hydrated summaries on `ActivityLogSchema`, `needsMigration` query param, mandatory `endFatigueCheckIn` on completed create/finish, non-nullable `endFatigueCheckIn` on `PATCH`, and duplicate existing start/end check-in validation.
- Updated unit tests in `packages/shared/src/schemas/__tests__/schemas.test.ts` (16/16 shared unit tests passing).

### 2.2 PostgreSQL 18 Migration & Drizzle Layer (`apps/api/src/db`)
- `apps/api/src/db/migrations/0002_phase15_activity_checkins_stage1.sql` (+ `meta/_journal.json`) — Drops `activity_templates.default_impact` and `activity_logs.impact_level`, expands `kind` constraints to include `'neutral'`, adds `start_fatigue_entry_id` (`ON DELETE SET NULL`) and `end_fatigue_entry_id` (`ON DELETE RESTRICT`), applies Stage 1 `chk_activity_logs_status_fields` (preserving legacy completed rows with `end_fatigue_entry_id IS NULL` while enforcing `in_progress` invariants), adds `chk_activity_logs_distinct_fatigue_entries`, and adds partial indexes `idx_activity_logs_start_fatigue` and `idx_activity_logs_end_fatigue`.
- Updated `apps/api/src/db/schema.ts`, `apps/api/src/db/serializers.ts`, and `apps/api/src/utils/errors.ts` (added `isPgForeignKeyViolation` and `isPgCheckViolation`).

### 2.3 Fastify REST API (`apps/api/src`)
- `apps/api/src/services/activityCheckIns.ts` — Shared transactional check-in resolver (`resolveActivityCheckIn`), batch activity hydration (`hydrateActivityLogs`), and batch linked-activity lookup (`fetchLinkedActivitiesByFatigueIds`).
- `apps/api/src/routes/activityTemplates.ts` — Dropped `defaultImpact` and updated support/summaries for `'neutral'`.
- `apps/api/src/routes/fatigue.ts` — Hydrates `linkedActivities` on `GET`/`PATCH` and blocks `DELETE` with `409 FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END` (naming linked activities) when referenced as an activity's ending check-in while cleanly unlinking starting check-ins (`ON DELETE SET NULL`).
- `apps/api/src/routes/activityLogs.ts` — Transactional `POST /`, `POST /start`, `POST /:id/finish`, and `PATCH /:id` (inheriting single-day `activity_date` on inline check-ins per FR-4), `needsMigration=true` query filter, rollback safety on `404`/`409` conflicts, `createdFatigueEntryIds` tracking for 1-click Undo, and `DELETE` preserving linked check-ins as standalone rows.
- `apps/api/src/app.ts` — Registered `setErrorHandler` and `setNotFoundHandler` **before** route plugins so Fastify's plugin encapsulation applies the custom `ApiErrorEnvelope` formatter to all Zod schema validation errors (fixing a latent Fastify encapsulation bug surfaced by schema-level required fields).

### 2.4 Web UI & Temporary `/migration` Flow (`apps/web/src`)
- `apps/web/src/styles/index.css` & `apps/web/src/components/activityKindMeta.ts` — Added calm light/dark `--accent-neutral` tokens and shared expected-outcome + fatigue summary helpers.
- `apps/web/src/api/hooks.ts` — Added `needsMigration`, `useUnmigratedActivityLogs()`, updated mutation return types to `ActivityLogMutationResponse`, and added cross-invalidation between `activityLogs` and `fatigueEntries`.
- `apps/web/src/components/ActivityCheckInPicker.tsx` — Reusable picker supporting `None` (when optional), `New 1–10` (+ Crash/PEM + note), and `Use existing` (check-ins on the target date with linked-activity tags and duplicate-endpoint exclusion).
- Updated `QuickActivityCard.tsx`, `InProgressActivityCard.tsx`, `FinishActivityModal.tsx`, `ActivityLibraryTab.tsx`, `TodayPage.tsx`, `Sidebar.tsx`, and `App.tsx`:
  - `/` stays strictly logging-only (FR-7: zero migration notices or feeds).
  - 1-click Undo after logging or finishing deletes the activity first and removes only brand-new `createdFatigueEntryIds` (preserving any pre-existing attached check-in).
  - `/today` displays start→end fatigue summaries on activity cards, subtle linked-activity tags on check-ins, calm `409` inline feedback when deleting an activity's ending check-in, and the temporary migration banner while legacy logs remain.
- `apps/web/src/pages/MigrationPage.tsx` — Temporary `/migration` screen listing unmigrated Phase 1 activities with inline existing/new ending check-in backfilling, optional starting check-in, editable expected outcome, and delete option.

### 2.5 Tests & Documentation
- Updated unit tests (`schemas.test.ts`, `App.test.tsx`), DB integration tests (`phase1.integration.test.ts`), Playwright E2E specs (`02-fatigue-checkins.spec.ts`, `03-activities-and-library.spec.ts`), and `docs/usage-guide.md`.

---

## 3. Verification Evidence

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (ESLint + Prettier) | **PASS** |
| Unit tests | `pnpm test:unit` | **PASS** — 21/21 (`shared`: 16, `api`: 2, `web`: 3) |
| API & DB integration tests | `scripts/run-integration.ps1` (ephemeral `fatigue_manager_test`) | **PASS** — 15/15 (Phase 0 + Phase 1 + Phase 1.5 Stage 1 + `fatigue_readonly`) |
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Containerized Playwright E2E | `scripts/run-e2e.ps1` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 12/12 across `01`–`04` (19.9s) |
| Pre-deploy live DB backup | `scripts/backup-db.ps1` | **PASS** — `backups/fatigue_manager_20261231-094425.dump` (24,824 bytes) |
| Live production deploy | `docker compose up --build -d --wait` | **PASS** — `postgres`, `api`, `web` all healthy |
| Live health & readonly SQL | `GET /api/v1/health` + `scripts/query-readonly.ps1` | **PASS** — `{"status":"ok","db":"connected"}`, `total_completed = 6`, `needs_migration = 6` |

---

## 4. Engineering Notes

- **Fastify Error-Handler Encapsulation Fix (`apps/api/src/app.ts`):** Moving `app.setErrorHandler` and `app.setNotFoundHandler` before `app.register(...)` route calls ensured schema validation errors (such as missing `endFatigueCheckIn`) inside encapsulated route plugins serialize cleanly as `400 VALIDATION_ERROR` matching `ApiErrorEnvelopeSchema` instead of falling back to Fastify's default error handler.
- **Single-Day `activity_date` Inheritance (FR-4):** All inline `startFatigueCheckIn` and `endFatigueCheckIn` rows created during activity log creation, start, finish, or edit inherit the activity's single `activity_date`, and `FinishActivityModal` binds both check-in pickers to `startDate`.
