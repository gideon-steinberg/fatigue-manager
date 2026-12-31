# Phase 2 Completion Report — Strictly Single-Day Upcoming Events & Post-Event Conversion

- **Date Completed:** 2027-01-01
- **Status:** Complete (all Phase 2 exit criteria verified; backed up and deployed to daily production stack; changes left uncommitted in working tree per workflow rules)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Prior Report:** [Phase 1.6.1 Completion Report](phase-1.6.1-completion-report.md)
- **Next Phase:** Phase 3 (MVP Completion) — Unified Timeline, Settings, One-Way JSON/CSV Export, Backup Verification & AI Read-Only Access

---

## 1. Executive Summary

Phase 2 delivered strictly single-day upcoming events and atomic post-event conversion into completed activity logs with linked fatigue check-ins while preserving the distraction-free default **Log** landing screen (`/`):

1. **Strictly Single-Day Upcoming Events (`upcoming_events`):** Added PostgreSQL migration `0007_phase2_upcoming_events.sql` (creating `upcoming_events` with expected outcome `kind` [`draining` | `restorative` | `neutral`], optional `start_time`, optional `activity_template_id`, `status` [`upcoming` | `converted` | `completed_without_log` | `cancelled`], `set_updated_at()` trigger, and `fk_activity_logs_source_event` foreign key on `activity_logs.source_event_id` with `ON DELETE SET NULL`), with no `end_date` and no legacy `1–5` `expected_impact` scale.
2. **Atomic Post-Event Conversion (`POST /api/v1/events/:id/convert`):** Built `apps/api/src/services/eventConversion.ts` and `/api/v1/events*` routes supporting full CRUD, strict `event_date < today` (`Pacific/Auckland`) pending-conversion discovery, and transactional conversion that carries `start_time` forward into `started_at` in `Pacific/Auckland`, enforces same-day bounds, strictly auto-calculates `duration_minutes` (no manual duration input), supports `"Times are an estimate"` (`times_are_estimated`), links optional starting and mandatory ending `1–10` fatigue check-ins (new or existing), and prevents duplicate or non-upcoming conversions (`409 Conflict`).
3. **Upcoming Events Tab, Today Coming Up Panel & Gentle Conversion Prompts:** Implemented `UpcomingEventsTab` (with `?tab=events` routing on `/library`), reusable `ConvertEventModal`, and `/today`'s **Coming Up (Next 7 Days)** panel (with optional `"Log now"` on events scheduled for today) plus the gentle post-event conversion banner strictly for past events (`event_date < today`). `/` (**Log**) remains strictly logging-only per FR-7.

---

## 2. Deliverables Implemented

### 2.1 Shared Contracts (`packages/shared`)
- `packages/shared/src/schemas/common.ts` — Added `LocalTime24hSchema` (`HH:mm`).
- `packages/shared/src/schemas/event.ts` (+ `packages/shared/src/index.ts`) — Added `EditableEventStatusSchema`, `UpcomingEventSchema`, `UpcomingEventsResponseSchema`, `ListUpcomingEventsQuerySchema`, `CreateUpcomingEventSchema`, `UpdateUpcomingEventSchema` (forbidding direct `PATCH` to `'converted'`), and `ConvertUpcomingEventSchema` (enforcing mandatory `endFatigueCheckIn`, distinct start/end check-in IDs, single-day `Pacific/Auckland` bounds, `timesAreEstimated` timestamp dependency, and omitting manual `durationMinutes`).

### 2.2 PostgreSQL 18 Migration, Drizzle Schema & Serializer (`apps/api/src/db`)
- `apps/api/src/db/migrations/0007_phase2_upcoming_events.sql` (+ `meta/_journal.json` `idx: 7`) — Creates `upcoming_events`, check constraints, `idx_upcoming_events_status_date`, `trg_upcoming_events_updated_at`, and `fk_activity_logs_source_event` on `activity_logs.source_event_id`.
- `apps/api/src/db/schema.ts` & `apps/api/src/db/serializers.ts` — Added `upcomingEvents` Drizzle table, `UpcomingEventRow` type, `activityLogs.sourceEventId` FK reference, `normalizePgTimeToHHmm()`, and `serializeUpcomingEvent()`.

### 2.3 Backend Conversion Service & REST Routes (`apps/api/src`)
- `apps/api/src/services/eventConversion.ts` — Implemented transactional `convertUpcomingEventToActivity()` with conditional status lock (`WHERE id = $1 AND status = 'upcoming'`), template category/kind resolution (clearing `activityTemplateId` if `kind` overrides template), `start_time` carry-forward via `nzDateAndTimeToIso`, same-day timestamp validation, auto-calculated duration, and linked fatigue check-in creation/attachment via `resolveActivityCheckIn()`.
- `apps/api/src/routes/events.ts` & `apps/api/src/app.ts` — Registered `GET /api/v1/events`, `GET /api/v1/events/pending-conversion`, `POST /api/v1/events`, `PATCH /api/v1/events/:id`, `POST /api/v1/events/:id/convert`, and `DELETE /api/v1/events/:id` with OpenAPI 3.1 Zod schemas.

### 2.4 Web Frontend (`apps/web/src`)
- `apps/web/src/styles/index.css` — Added calm `--accent-event` and `--accent-event-soft` design tokens for light and dark themes.
- `apps/web/src/api/hooks.ts` — Added `queryKeys.events`, `queryKeys.pendingConversionEvents`, `useUpcomingEvents()`, `usePendingConversionEvents()`, `useCreateUpcomingEvent()`, `useUpdateUpcomingEvent()`, `useConvertUpcomingEvent()`, and `useDeleteUpcomingEvent()`.
- `apps/web/src/components/ConvertEventModal.tsx` — Reusable conversion modal supporting expected outcome confirmation, mandatory ending check-in & collapsible optional starting check-in (`ActivityCheckInPicker`), carried `startTime` with auto-calculated duration preview (no manual duration input), `"Use typical duration"` shortcut when linked to a template, and `"Times are an estimate"`.
- `apps/web/src/components/UpcomingEventsTab.tsx` & `apps/web/src/pages/LibraryEventsPage.tsx` — Replaced Phase 2 placeholder with full Upcoming Events management (pending-conversion banner, strictly single-day create form with optional template prefill, status-filtered list with inline edit/dismiss/cancel/convert/delete) and `?tab=activities|factors|events` query-param sync.
- `apps/web/src/pages/TodayPage.tsx` — Added gentle post-event conversion banner strictly for `event_date < today` and a two-column desktop layout placing **Coming Up (Next 7 Days)** (with optional `"Log now"` on today's events and `+ Add Event` linking to `/library?tab=events`) beside **Today's Log**.

### 2.5 Automated Tests & Living Documentation
- **Unit tests:** Extended `packages/shared/src/schemas/__tests__/schemas.test.ts` (Phase 2 event/conversion schemas) and `apps/web/src/__tests__/App.test.tsx` (Upcoming Events tab & `?tab=events` routing).
- **Integration tests:** Added `apps/api/src/test/integration/phase2.integration.test.ts` covering migration `0007`, constraints, `fk_activity_logs_source_event` `ON DELETE SET NULL`, `fatigue_readonly` grants, OpenAPI publication, CRUD, strict `< todayNz` pending-conversion boundary, and atomic conversion + `400`/`409` error paths.
- **Playwright E2E tests:** Added `tests/e2e/specs/06-events-and-conversion.spec.ts` covering single-day event creation, `/today` Coming Up vs. `/` isolation, no premature prompt on today's events, past-event conversion with `startTime` carry-forward / auto duration / estimated times / check-ins / reload persistence / `409` duplicate rejection, and dismiss/cancel/edit/delete flows.
- **Living docs:** Updated status headers and roadmap progress across `docs/project-scaffolding.md`, `docs/requirements.md`, `docs/data-model.md`, `docs/api-and-ai-access.md`, `docs/ui-flows.md`, and `docs/testing-and-e2e.md`.

---

## 3. Verification Evidence

All automated verification ran strictly against the isolated ephemeral `fatigue-e2e` stack (never touching `fatigue_pgdata` or `127.0.0.1:8080`, per NFR-13), followed by a backed-up live production deployment:

| Gate | Command / Check | Result |
|---|---|---|
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (`eslint . && prettier --check .`) | **PASS** |
| Unit tests | `pnpm test:unit` | **PASS** — 28/28 (`shared`: 17, `api`: 7, `web`: 4) |
| API & DB integration tests | `scripts/run-integration.ps1` (ephemeral `fatigue_manager_test`) | **PASS** — 23/23 (`phase0`: 8, `phase1`: 7, `phase16`: 5, `phase2`: 3) |
| Targeted Playwright E2E | `scripts/run-e2e.ps1 -Spec "06-events-and-conversion.spec.ts"` | **PASS** — 2/2 (9.3s) |
| Full Playwright E2E suite | `scripts/run-e2e.ps1` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 17/17 across `01`–`06` (26.4s) |
| Pre-deploy live DB backup | `scripts/backup-db.ps1` | **PASS** — `backups/fatigue_manager_20270101-090203.dump` (28,368 bytes) |
| Live production deploy | `docker compose up --build -d --wait` | **PASS** — `postgres`, `api`, `web` all healthy |
| Live API verification | `GET http://127.0.0.1:8080/api/v1/health` & `/api/v1/events/pending-conversion` | **PASS** — `{"status":"ok","db":"connected"}`; `{"items":[]}` |
| Live schema & readonly verification | `scripts/query-readonly.ps1` (`fatigue_readonly`) | **PASS** — `fatigue_entries = 19`, `activity_logs = 16`, `upcoming_events = 0`, `source_event_fk = 1` |

---

## 4. Design Notes & Deviations

- **Conversion HTTP status (`201 Created`):** `POST /api/v1/events/:id/convert` returns `201 Created` with `{ activity, createdFatigueEntryIds }` matching `ActivityLogMutationResponseSchema` because it atomically creates a new completed `activity_logs` resource.
- **Foreign key on `activity_logs.source_event_id`:** Migration `0007` adds `fk_activity_logs_source_event` (`ON DELETE SET NULL`) referencing `upcoming_events(id)` so deleting a previously converted event preserves its historical `activity_logs` row cleanly.
- **Working tree uncommitted:** Per `AGENTS.md` git workflow rules, all Phase 2 changes remain uncommitted in the working tree for user validation.
