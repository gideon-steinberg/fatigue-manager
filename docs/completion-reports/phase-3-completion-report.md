# Phase 3 Completion Report — Unified Timeline, Settings, One-Way JSON/CSV Export, Backup Verification & AI Read-Only Access (MVP Complete)

- **Date Completed:** 2027-01-01
- **Status:** Complete (all Phase 3 & MVP exit criteria verified; isolated backup → volume wipe → restore round-trip verified; backed up and deployed to daily production stack; changes left uncommitted in working tree per workflow rules)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Prior Report:** [Phase 2 Completion Report](phase-2-completion-report.md)
- **Next Phase:** Phase 4 (Pre-Analytics Print Export) — Printable A4 Weekly PDF Export

---

## 1. Executive Summary

Phase 3 completes the Fatigue Manager MVP and makes the application ready for sustained daily personal data collection and ad-hoc AI analysis:

1. **Managed `v_unified_timeline` SQL View:** Added `v_unified_timeline` in `apps/api/src/db/views.sql` uniting `fatigue_entries` (using `entry_date` and nullable `occurred_at`, never leaking retroactive `recorded_at`), completed `activity_logs` (`WHERE status = 'completed'`, with joined `start_fatigue_level` / `end_fatigue_level` and `times_are_estimated`), active `upcoming_events` (`WHERE status = 'upcoming'`, computing `Pacific/Auckland` `item_time`), and day-level `daily_context_entries`, with `fatigue_readonly` `SELECT` grants reapplied idempotently on every API startup.
2. **Settings, Timeline & One-Way Export REST API:** Implemented `GET`/`PATCH /api/v1/settings`, day-grouped `GET /api/v1/timeline`, `GET /api/v1/export/json` (complete structured snapshot preserving full template libraries even when date-filtered), and `GET /api/v1/export/csv` (RFC 4180 CSV across `fatigue_entries`, completed `activity_logs`, `daily_context_entries`, and `upcoming_events`), all published in OpenAPI 3.1.
3. **Unified Timeline (`/timeline`) & Settings/Data (`/settings`) UI with Persisted Theme:** Replaced both placeholders with full desktop views: `/timeline` offers Day and `en-NZ` Monday–Sunday 7-Day Week modes, day-level Daily Context inline add/edit/delete, chronological check-ins (with linked-activity tags and `—` for untimed retroactive entries), completed activities (`est.` badge, auto-calculated duration, start→end fatigue summary), active upcoming events, neutral unlogged days, and inline edit/delete/conversion modals; `/settings` wires persistent Light/Dark theme to PostgreSQL (synced with the sidebar), provides one-way JSON/CSV downloads with clear `pg_dump` backup/restore distinction, and surfaces backup & read-only SQL quick references.
4. **Backup/Restore Round-Trip & Antigravity Read-Only Access:** Verified full backup → volume wipe (`down -v`) → restore round-trip on an isolated disposable Compose project (`fatigue-backup-verify`, `WEB_PORT=8082`) with 100% data parity and intact `fatigue_readonly` permissions, then deployed to the live stack and verified read-only SQL (`v_unified_timeline`) and JSON export access over collected MVP data.

---

## 2. Deliverables Implemented

### 2.1 Shared Contracts (`packages/shared`)
- `packages/shared/src/schemas/timeline.ts` — Added `TimelineQuerySchema`, `TimelineDaySchema`, and `TimelineResponseSchema`.
- `packages/shared/src/schemas/export.ts` — Added `EXPORT_CSV_DATASET_VALUES`, `ExportCsvDatasetSchema`, `ExportDateRangeQuerySchema`, `ExportCsvQuerySchema`, and `ExportJsonSnapshotSchema`.
- `packages/shared/src/index.ts` — Re-exported timeline and export schemas.

### 2.2 PostgreSQL View, Serializers, Services & REST Routes (`apps/api`)
- `apps/api/src/db/views.sql` — Defined `v_unified_timeline` and reapplied `fatigue_readonly` `SELECT` grants across all tables, views, and sequences in `public`.
- `apps/api/src/db/serializers.ts` — Added `serializeUserSettings()`.
- `apps/api/src/routes/settings.ts` — Registered `GET /api/v1/settings` and `PATCH /api/v1/settings` with `ensureUserSettingsRow()`.
- `apps/api/src/routes/timeline.ts` — Registered `GET /api/v1/timeline` returning ordered NZ calendar dates (including empty unlogged days) with hydrated check-ins, completed activities, daily context, and active upcoming events.
- `apps/api/src/services/exportJson.ts`, `apps/api/src/services/exportCsv.ts`, and `apps/api/src/routes/export.ts` — Implemented structured JSON export, pure RFC 4180 CSV serialization (`escapeCsvCell`, `formatCsv`), and `GET /api/v1/export/json` + `GET /api/v1/export/csv` with `Pacific/Auckland`-timestamped attachment filenames.
- `apps/api/src/app.ts` — Registered `settingsRoutes`, `timelineRoutes`, and `exportRoutes`.

### 2.3 Web Frontend (`apps/web`)
- `apps/web/src/api/hooks.ts` — Added `useSettings()`, `useUpdateSettings()` (with optimistic cache updates), and `useTimeline()`, and added `['timeline']` invalidation across all fatigue, activity, daily context, and event mutations.
- `apps/web/src/App.tsx` — Persisted theme state via `useSettings()` / `useUpdateSettings()` so light/dark selection stays synchronized between sidebar and `/settings` across full reloads.
- `apps/web/src/components/dayFeedSort.ts` — Extracted shared chronological day-feed sorting helper used by both `TodayPage` and `TimelinePage`.
- `apps/web/src/pages/TimelinePage.tsx` — Implemented full Day / 7-Day Week unified timeline with date navigation, date jumper, inline Daily Context CRUD, fatigue/activity/event rendering, and inline edit/conversion modals.
- `apps/web/src/pages/SettingsPage.tsx` — Implemented Appearance switcher, One-Way Data Export card (optional date range + JSON & 4 CSV dataset downloads + explicit one-way vs. `pg_dump` notice), Backup & Antigravity Read-Only SQL quick reference, and Runtime/Locale status card.

### 2.4 Backup/Restore Scripts, Automated Tests & Documentation
- `scripts/backup-db.ps1` & `scripts/restore-db.ps1` — Added optional `-ComposeProject` parameter (defaulting to the standard production stack) and expanded `restore-db.ps1` post-restore `fatigue_readonly` verification to include `upcoming_events` and `v_unified_timeline`.
- **Unit tests:** Extended `packages/shared/src/schemas/__tests__/schemas.test.ts` (Phase 3 timeline & export schemas), added `apps/api/src/test/unit/exportCsv.test.ts` (RFC 4180 CSV escaping/CRLF formatting), and extended `apps/web/src/__tests__/App.test.tsx` (`/timeline` and `/settings`).
- **Integration tests:** Added `apps/api/src/test/integration/phase3.integration.test.ts` covering `v_unified_timeline` + `fatigue_readonly` + idempotent `runMigrations()`, `/api/v1/settings`, `/api/v1/timeline`, `/api/v1/export/json`, `/api/v1/export/csv`, and OpenAPI publication.
- **Playwright E2E tests:** Added `tests/e2e/specs/07-timeline.spec.ts` and `tests/e2e/specs/08-settings-and-export.spec.ts`; updated `tests/e2e/playwright.config.ts` with `acceptDownloads: true` and container-local `launchOptions.downloadsPath: '/tmp/playwright-downloads'` (see Design Notes below).
- **Living docs:** Updated status headers and progress across `docs/project-scaffolding.md`, `docs/requirements.md`, `docs/data-model.md`, `docs/api-and-ai-access.md`, `docs/ui-flows.md`, `docs/testing-and-e2e.md`, and `docs/database-backup.md`.

---

## 3. Verification Evidence

All automated verification ran strictly against isolated ephemeral stacks (`fatigue-e2e` and disposable `fatigue-backup-verify`, never touching `fatigue_pgdata` or `127.0.0.1:8080`, per NFR-13), followed by a backed-up live production deployment:

| Gate | Command / Check | Result |
|---|---|---|
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (`eslint . && prettier --check .`) | **PASS** |
| Unit tests | `pnpm test:unit` | **PASS** — 33/33 (`shared`: 18, `api`: 9, `web`: 6) |
| API & DB integration tests | `scripts/run-integration.ps1` (ephemeral `fatigue_manager_test`) | **PASS** — 27/27 (`phase0`: 8, `phase1`: 7, `phase16`: 5, `phase2`: 3, `phase3`: 4) |
| Full Playwright E2E suite | `scripts/run-e2e.ps1` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 19/19 across `01`–`08` (31.9s) |
| Isolated backup → volume wipe → restore round-trip | Disposable `-p fatigue-backup-verify` (`WEB_PORT=8082`): seed 7 tables → `backup-db.ps1` → `down -v` → recreate → `restore-db.ps1` → parity + `fatigue_readonly` write-denial check → teardown | **PASS** — 100% parity (`user_settings` theme=`dark`, `fatigue_entries`=2, `activity_templates`=1, `activity_logs`=1 with `timesAreEstimated=true`, `daily_factor_templates`=1, `daily_context_entries`=1, `upcoming_events`=1, `v_unified_timeline`=5); `fatigue_readonly` `INSERT` rejected (`permission denied`) |
| Pre-deploy live DB backup | `scripts/backup-db.ps1` | **PASS** — `backups/fatigue_manager_20270101-093453.dump` (32,215 bytes) |
| Live production deploy | `docker compose up --build -d --wait` | **PASS** — `postgres`, `api`, `web` all healthy |
| Live API & JSON export check | `GET http://127.0.0.1:8080/api/v1/health`, `/settings`, `/timeline`, `/export/json` | **PASS** — `ok/connected`; `theme=light`; `2026-12-28..2027-01-03` (7 days); `schemaVersion=1`, `fatigue=19`, `activities=16`, `context=2`, `events=2` |
| Live Antigravity read-only SQL check | `scripts/query-readonly.ps1` on `v_unified_timeline` | **PASS** — `activity=15` (completed only), `daily_context=2`, `event=2`, `fatigue=19` |

---

## 4. Design Notes & Deviations

- **Container-Local Playwright `downloadsPath` (`tests/e2e/playwright.config.ts`):** `@playwright/test` defaults Chromium's download staging directory to `outputDir` (`/e2e/test-results`), which in `docker-compose.test.yml` is bind-mounted from Windows (`./tests/e2e/test-results`). Chromium cancels Linux downloads written directly to that Windows bind mount (`download.path: canceled`). Configuring `launchOptions: { downloadsPath: '/tmp/playwright-downloads' }` keeps downloads on container-local `/tmp` while leaving `test-results/` and `playwright-report/` bind mounts intact (and ensures Phase 4's `09-pdf-export.spec.ts` downloads work cleanly as well).
- **`fetch` + `Blob` Export Downloads (`SettingsPage.tsx`):** Settings export buttons fetch `/api/v1/export/json` and `/api/v1/export/csv?dataset=...`, preserve the server's `Content-Disposition` filename, and trigger a local Blob download so API errors remain calmly surfaced in-page with loading/toast feedback, while the REST endpoints still return `Content-Disposition: attachment` for direct URL / curl / Antigravity usage.
- **Working tree uncommitted:** Per `AGENTS.md` git workflow rules, all Phase 3 changes remain uncommitted in the working tree for user validation.
