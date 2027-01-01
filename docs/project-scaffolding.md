# Fatigue Manager — Project Scaffolding Blueprint & Roadmap

> **Status:** Phase 3.1 Complete (MVP + Graphical Single-Day Timeline Complete) — **Phase 4** (Printable A4 Weekly PDF Export) Next  
> **Purpose:** Living blueprint for the implemented Phases 0–3.1 MVP ([ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md)) and Phases 4–7 post-MVP roadmap in Google Antigravity. See [Phase 3.1 Completion Report](completion-reports/phase-3.1-completion-report.md) for verified Phase 3.1 deliverables.

---

## 1. Target Repository Structure

When implementation begins, the repository will be scaffolded as a lightweight TypeScript monorepo:

```text
Fatigue Manager/
├── AGENTS.md                        # Antigravity project instructions, conventions & verification commands
├── README.md                        # Project overview & quick start
├── .dockerignore                    # Excludes host node_modules, dist, .env, backups, test artifacts from Docker builds
├── .env.example                     # Safe local environment defaults (committed)
├── .gitattributes                   # Enforces LF line endings for .sh, .sql, .conf across Windows/Linux
├── .gitignore                       # Ignores node_modules, dist, .env, backups/*.dump, Playwright results
├── .prettierrc                      # Shared Prettier formatting rules (+ .prettierignore)
├── eslint.config.mjs                # Unified ESLint flat config across workspace packages
├── package.json                     # Workspace root scripts (build, lint, typecheck, test:unit, test:integration, test:e2e)
├── pnpm-workspace.yaml              # Declares apps/* and packages/* + pnpm 12 allowBuilds (esbuild)
├── tsconfig.base.json               # Shared strict TypeScript compiler options
├── docker-compose.yml               # Daily local runtime (postgres + api + web on 127.0.0.1:8080, fatigue_pgdata)
├── docker-compose.test.yml          # Isolated ephemeral verification & E2E stack (-p fatigue-e2e, tmpfs Postgres + built api/web on 127.0.0.1:8081 + Playwright, NFR-11 & NFR-13)
│
├── docs/                            # Living architecture & product documentation
│   ├── requirements.md
│   ├── architecture.md
│   ├── data-model.md
│   ├── api-and-ai-access.md
│   ├── ui-flows.md
│   ├── testing-and-e2e.md
│   ├── project-scaffolding.md
│   ├── database-backup.md           # Dedicated database backup & restore process guide (created in Phase 1)
│   ├── completion-reports/          # Per-phase implementation completion reports & design deviations
│   │   └── phase-0-completion-report.md
│   └── adrs/
│       ├── 001-tech-stack-vite-react-fastify.md
│       ├── 002-postgres-drizzle-and-sql-views.md
│       ├── 003-local-only-docker-no-auth.md
│       ├── 004-ai-accessibility-and-antigravity-maintainability.md
│       ├── 005-containerized-playwright-e2e-testing.md
│       └── 006-activity-fatigue-checkins-over-impact-scale.md
│
├── packages/
│   └── shared/                      # Shared Zod schemas, DTOs, enums, pure helpers
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── enums.ts             # ActivityKind, ActivityLogStatus, EventStatus, Theme
│           ├── schemas/             # fatigue.ts, activity.ts, dailyContext.ts, event.ts, settings.ts, analytics.ts
│           └── utils/               # locale.ts (Pacific/Auckland & en-NZ constants/formatters), dates.ts (DST-safe)
│
├── apps/
│   ├── api/                         # Fastify + TypeScript + Drizzle ORM backend
│   │   ├── Dockerfile               # Multi-stage Node 22 Alpine build (includes tzdata for Pacific/Auckland)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── drizzle.config.ts
│   │   ├── scripts/
│   │   │   └── copy-db-assets.mjs   # Copies migrations/ and views.sql into dist/db/ on build
│   │   └── src/
│   │       ├── server.ts            # Fastify bootstrap & graceful shutdown
│   │       ├── app.ts               # App factory (used by server.ts and Vitest .inject() tests)
│   │       ├── db/
│   │       │   ├── client.ts        # Postgres pool + Drizzle instance
│   │       │   ├── schema.ts        # Drizzle table definitions
│   │       │   ├── migrate.ts       # Startup view-drop -> Drizzle migration runner -> views.sql applier
│   │       │   ├── views.sql        # Idempotent SQL views (MVP v_unified_timeline + Phase 5 analytics) & fatigue_readonly grants
│   │       │   └── migrations/      # Versioned Drizzle SQL table migrations
│   │       ├── routes/              # health, settings, fatigue, templates, logs, dailyContext, dataChecks (1.6), events (2), timeline (3), export (3 + PDF in 4), analytics (5)
│   │       ├── services/            # activityCheckIns, chronologyCheck (1.6), eventConversion (2), exportCsv/exportJson (3), exportPdf (4), analytics (5)
│   │       └── test/
│   │           ├── unit/            # Pure Vitest unit tests (no DB)
│   │           └── integration/     # DB-backed Fastify .inject() integration tests (fatigue_manager_test)
│   │
│   └── web/                         # React + Vite + TypeScript + Tailwind SPA
│       ├── Dockerfile               # Multi-stage Vite build -> Nginx Alpine (+ tzdata)
│       ├── nginx.conf               # Serves SPA fallback, no-store on index.html (so F5 loads fresh builds), proxies /api/* to http://api:3001
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts           # Vite production build config
│       └── src/
│           ├── main.tsx
│           ├── App.tsx              # Router + QueryClientProvider + ThemeProvider
│           ├── api/                 # Typed fetch wrapper & TanStack Query hooks
│           ├── components/          # Sidebar, FatiguePicker, ActivityQuickLog, InProgressActivityCard, DailyContextQuickAdd, TimelineDayChart (3.1), EmptyState
│           ├── pages/               # LogPage (/), TodayPage (/today), TimelinePage, DataCheckPage (/data-check, 1.6), LibraryEventsPage, SettingsPage (+ PatternsPage in Phase 5)
│           └── styles/              # Calm light/dark design tokens
│
├── tests/
│   └── e2e/                         # Containerized Playwright E2E suite (Chromium desktop 1920x1080)
│       ├── Dockerfile               # Pinned mcr.microsoft.com/playwright image matching @playwright/test
│       ├── package.json             # @playwright/test + pg (for ephemeral test DB reset/seeding)
│       ├── tsconfig.json
│       ├── playwright.config.ts     # workers: 1, baseURL http://fatigue-web, traces/screenshots on failure
│       ├── fixtures/                # runtimeHygiene fixture, ephemeral DB reset/seed helpers
│       ├── specs/                   # 01-smoke through 08-settings-and-export (MVP; 07-timeline extended in 3.1) + 09-pdf-export (Phase 4) + 10-patterns-analytics (Phase 5)
│       ├── test-results/            # Git-ignored host mount for JSON report, traces & failure screenshots
│       └── playwright-report/       # Git-ignored host mount for HTML test report
│
├── infra/
│   └── postgres/
│       └── init/
│           └── 01-create-readonly-role.sh  # Sets DB Pacific/Auckland TZ + creates fatigue_readonly role from env vars with SELECT-only privileges
│
├── scripts/
│   ├── backup-db.ps1                # Runs pg_dump -Fc inside postgres container + docker compose cp -> ./backups/ (binary-safe on Windows PowerShell)
│   ├── restore-db.ps1               # Stops api, docker compose cp dump -> container, pg_restore --clean --if-exists --no-owner, verifies grants/counts, restarts api
│   ├── query-readonly.ps1           # Helper wrapper to run read-only SQL via fatigue_readonly
│   ├── run-integration.ps1          # Starts ephemeral fatigue-e2e postgres (127.0.0.1:5433), runs DB integration tests & tears down -v
│   └── run-e2e.ps1                  # Runs isolated fatigue-e2e stack (full or targeted spec) & tears down -v
│
└── backups/                         # Local git-ignored folder for timestamped Postgres backups
    └── .gitkeep
```

---

## 2. Docker Compose Service Specification

| Service | Base Image | Host Binding | Depends On | Key Config |
|---|---|---|---|---|
| `postgres` | `postgres:18-alpine` | Internal only by default (optional `127.0.0.1:5432:5432` profile) | — | Named volume `fatigue_pgdata:/var/lib/postgresql`, `TZ=Pacific/Auckland`, `PGTZ=Pacific/Auckland`, init script `./infra/postgres/init/01-create-readonly-role.sh` (sets DB `TimeZone = 'Pacific/Auckland'` and creates `fatigue_readonly`), healthcheck `pg_isready` |
| `api` | `node:22-alpine` (multi-stage + `tzdata`) | Internal `:3001` (proxied by `web` at `/api/*`) | `postgres` (`service_healthy`) | `TZ=Pacific/Auckland`, runs Drizzle migrations + `views.sql` on boot, connects via `fatigue_app`, exposes `/api/v1/health` healthcheck |
| `web` | `nginx:alpine` (built from `node:22-alpine` + `tzdata`) | `127.0.0.1:8080:80` | `api` (`service_healthy`) | `TZ=Pacific/Auckland`, serves Vite SPA bundle (`<html lang="en-NZ">`) with `no-store` on `index.html` (so pressing `F5` after a rebuild loads fresh assets), proxies `/api/*` and `/api/docs` to `http://api:3001`, explicit Docker `healthcheck` probing `http://127.0.0.1/` |

### Isolated Verification, Preview & E2E Compose Specification (`docker-compose.test.yml`, per NFR-11 & NFR-13)
Launched strictly under a separate Compose project (`-p fatigue-e2e`) using the **same built production Dockerfiles** so automated E2E runs, experimental migration checks, and optional manual WIP browser previews (`docker compose -p fatigue-e2e -f docker-compose.test.yml up --build web`) never touch `fatigue_pgdata` or collide with `127.0.0.1:8080`:

| Service | Base Image | Host Binding | Depends On | Key Config |
|---|---|---|---|---|
| `postgres` | `postgres:18-alpine` | `127.0.0.1:5433:5432` (loopback-only for `pnpm test:integration`; Playwright/API use internal `:5432`) | — | `tmpfs` storage on `/var/lib/postgresql` (ephemeral, **never** mounts `fatigue_pgdata`), DB `fatigue_manager_test`, `TZ=Pacific/Auckland`, `PGTZ=Pacific/Auckland`, same `01-create-readonly-role.sh` init mount, `pg_isready` healthcheck |
| `api` | Built from `apps/api/Dockerfile` | Internal `:3001` | `postgres` (`service_healthy`) | `TZ=Pacific/Auckland`, production image running startup Drizzle migrations + `views.sql` against `fatigue_manager_test`, `/api/v1/health` healthcheck |
| `web` | Built from `apps/web/Dockerfile` | `127.0.0.1:8081:80` (always mapped for optional manual preview / debug inspection; Playwright uses internal alias `http://fatigue-web`) | `api` (`service_healthy`) | `TZ=Pacific/Auckland`, production Nginx + Vite SPA bundle proxying `/api/*` to `api:3001`, network alias `fatigue-web` (prevents Chromium HSTS auto-upgrade on bare `web`), explicit Docker `healthcheck` probing `http://127.0.0.1/` |
| `playwright` | `mcr.microsoft.com/playwright:v1.66.1-noble` (`tests/e2e/Dockerfile`) | None | `web` (`service_healthy`) | Chromium desktop `1920×1080`, `TZ=Pacific/Auckland`, Playwright `timezoneId: 'Pacific/Auckland'` + `locale: 'en-NZ'`, `shm_size: "1gb"`, `E2E_BASE_URL=http://fatigue-web`, bind mounts for `./tests/e2e/test-results`, `./tests/e2e/playwright-report`, and read-only `specs/`/`fixtures/`/`playwright.config.ts` |

*(See [Testing & E2E](testing-and-e2e.md) and [ADR-005](adrs/005-containerized-playwright-e2e-testing.md) for full details.)*

### Environment Variables (`.env.example`)
```dotenv
# Fixed New Zealand timezone (NZST/NZDT DST-aware, per NFR-12)
TZ=Pacific/Auckland
PGTZ=Pacific/Auckland

# PostgreSQL credentials (local-only container)
POSTGRES_DB=fatigue_manager
POSTGRES_USER=fatigue_app
POSTGRES_PASSWORD=local_dev_password_change_if_desired
POSTGRES_READONLY_USER=fatigue_readonly
POSTGRES_READONLY_PASSWORD=local_readonly_password

# Local host port (bound strictly to 127.0.0.1)
WEB_PORT=8080

# API settings
NODE_ENV=production
LOG_LEVEL=info
```

---

## 3. Quality Gates & Antigravity Authoring Conventions

Because Google Antigravity authors and maintains the entire codebase, the root `AGENTS.md` (established in Phase 0) enforces these verification gates before any task is considered complete:

1. **Strict TypeScript Everywhere:** `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true` (where practical). No unapproved `any`.
2. **Unified Workspace Commands:**
   - `pnpm typecheck` — verifies `packages/shared`, `apps/api`, and `apps/web`
   - `pnpm lint` — ESLint + Prettier formatting checks
   - `pnpm test:unit` — fast host-side Vitest unit & schema tests (zero DB dependency)
   - `pnpm test:integration` — DB-backed Vitest + Fastify `.inject()` integration tests against the isolated ephemeral `fatigue_manager_test` PostgreSQL container (`scripts/run-integration.ps1`)
   - `pnpm build` — full TypeScript + Vite production build
   - `pnpm test:e2e` — runs the containerized Playwright E2E suite against the isolated `fatigue-e2e` Docker stack (supports passing a spec filter for targeted runs)
3. **Database Safety Rules:**
   - All table schema modifications happen via versioned Drizzle migrations (never manual `ALTER TABLE` commands inside running containers). On startup, `apps/api/src/db/migrate.ts` drops managed SQL views (`DROP VIEW IF EXISTS ... CASCADE`) prior to executing pending Drizzle migrations (so PostgreSQL never blocks `ALTER TABLE` migrations on view dependencies), then immediately runs `apps/api/src/db/views.sql` to recreate all views and reapply `SELECT` grants for `fatigue_readonly`.
   - All Drizzle `DATE` columns MUST remain string-typed (`mode: 'string'`) so `node-postgres` never coerces calendar dates into JavaScript `Date` objects, and every table with `updated_at` uses the shared PostgreSQL `set_updated_at()` `BEFORE UPDATE` trigger.
   - Any changes to Postgres container configuration, credentials/roles, or `scripts/backup-db.ps1` / `scripts/restore-db.ps1` must keep `docs/database-backup.md` up to date. Backup/restore scripts MUST use in-container `pg_dump`/`pg_restore` + `docker compose cp` (never PowerShell stdout redirection `>`) and stop/start `api` around restores.
   - All development verification, experimental migration checks, manual WIP previews, and E2E runs MUST execute against `docker-compose.test.yml` (`-p fatigue-e2e`, ephemeral `tmpfs` `fatigue_manager_test`, `127.0.0.1:8081`) and NEVER mount or touch `fatigue_pgdata` (per NFR-13). Only `docker-compose.yml` (`fatigue-manager`, `127.0.0.1:8080`) mounts `fatigue_pgdata`.
4. **Docker Verification:**
   - After infrastructure or schema changes, verify `docker compose up --build -d`, check `/api/v1/health`, and verify `fatigue_readonly` query access.
5. **Tiered Playwright E2E Verification Gate:**
   - **During feature work:** Run targeted Playwright spec(s) covering the modified feature (`pnpm test:e2e -- <spec>`).
   - **Before finishing any feature or phase (and whenever explicitly requested):** Run the full Playwright E2E suite (`pnpm test:e2e`) against freshly rebuilt test containers with strict runtime hygiene enabled (zero uncaught console/page errors or unexpected `>= 400` API responses).
6. **New Zealand Timezone & Locale Discipline (NFR-12):**
   - Always use `APP_TIMEZONE = 'Pacific/Auckland'` and `APP_LOCALE = 'en-NZ'` from `packages/shared` for date bucketing and UI formatting. Never use `en-US`, raw UTC date slicing (`toISOString().slice(0, 10)`), or hardcoded `+12`/`+13` offsets.

---

## 4. Phased Implementation Roadmap

Each phase is scoped to be cleanly implementable and testable in focused Antigravity sessions:

### Phase 0: Project Scaffolding & Vertical Slice ("Walking Skeleton") — ✅ Completed (2026-12-31)
> See [Phase 0 Completion Report](completion-reports/phase-0-completion-report.md) for full verification evidence and recorded deviations (including PostgreSQL 18 and `http://fatigue-web`).
- **Deliverables:** Monorepo configs, `AGENTS.md`, `docker-compose.yml` (daily-use stack, `fatigue_pgdata`, `127.0.0.1:8080`), and `docker-compose.test.yml` (`-p fatigue-e2e`, ephemeral `tmpfs` `fatigue_manager_test`, `127.0.0.1:8081`, NFR-11 & NFR-13) with `TZ=Pacific/Auckland`, Alpine `tzdata`, and explicit `web` Docker healthcheck; `packages/shared` NZ timezone/locale constants (`Pacific/Auckland`, `en-NZ`) and DST-safe date/time helpers (with Vitest NZST/NZDT transition tests); `tests/e2e/` containerized Playwright harness (`timezoneId: 'Pacific/Auckland'`, `locale: 'en-NZ'`, strict runtime hygiene fixture + ephemeral DB reset helper + `01-smoke-and-shell.spec.ts`); `scripts/run-integration.ps1` (for `pnpm test:integration` against ephemeral `127.0.0.1:5433/fatigue_manager_test`) and `scripts/run-e2e.ps1` (supporting `-Spec` and `-NoBuild`); Postgres shell init script (`01-create-readonly-role.sh` setting DB `Pacific/Auckland` timezone + creating `fatigue_readonly` from env vars); Drizzle setup with initial migration (`set_updated_at()` trigger + MVP `user_settings` [`theme` only] + `fatigue_entries`) + view-drop → migrate → `views.sql` startup runner; `/api/v1/health` + `/api/v1/openapi.json`; minimal React shell (`<html lang="en-NZ">`) with calm light-mode layout and `no-store` on `index.html` in Nginx so rebuilding containers + pressing `F5` loads fresh builds cleanly; binary-safe `docker compose cp` backup/restore scripts (`scripts/backup-db.ps1` and `scripts/restore-db.ps1` with `api` stop/start).
- **Exit Criteria:** `docker compose up --build` starts cleanly on `127.0.0.1:8080`; `index.html` serves with `Cache-Control: no-store`; `/api/v1/health` reports DB connected; `fatigue_readonly` executes a read-only `SELECT` and rejects an `INSERT`; `pnpm test:unit` and `pnpm test:integration` pass; `pnpm test:e2e` passes `01-smoke-and-shell.spec.ts` against the isolated `fatigue-e2e` stack (without touching `fatigue_pgdata`) with zero console/page/network errors.

### Phase 1 (MVP): Core Daily Logging (Fatigue Check-Ins, Activity Library/Logs & Daily Context) — ✅ Completed (2026-12-31)
> See [Phase 1 Completion Report](completion-reports/phase-1-completion-report.md) for full verification evidence and engineering notes.
- **Deliverables:** Full schema & API for `fatigue_entries`, `activity_templates` (draining + restorative), `activity_logs` (library + ad-hoc, optional `category` snapshot, instant log + Start/Finish/Discard in-progress tracking with single-active DB constraint), `daily_factor_templates` (reusable non-activity factor labels with soft-archiving), and `daily_context_entries` (strictly single-day non-activity context with no severity rating + idempotent `copy-from-previous-day`). Build the distraction-free default **Log** page (`/`) containing **only** Quick Fatigue Check-In (with 1-click Undo toast and collapsed retroactive date control), segmented Quick Log / Start Activity (with contextual Drain/Recovery 1–5 labels), the calm In-Progress Activity card (start timestamp only, no ticking clock; plus forgotten-activity cue on Finish), and the compact collapsed-by-default **Daily Context** quick-add strip (with `"Copy from yesterday"` shortcut), plus the separate review-only **Today** page (`/today`, Today's Daily Context pills + completed log feed with edit/delete) and the **Activity Library** and **Daily Factors** tabs on `/library`. Add Playwright specs `02-fatigue-checkins.spec.ts`, `03-activities-and-library.spec.ts`, and `04-daily-context.spec.ts`. Author a dedicated database backup & restore process guide (`docs/database-backup.md`, linked from `README.md`) documenting how to run backups, where backup files are stored and copied off-machine, how to verify dumps, and how to restore the database (since Phase 1 is when real daily logging begins).
- **Exit Criteria:** Default `/` screen contains only quick logging controls (including the collapsed Daily Context quick-add; no feeds/events/banners); user can log multiple fatigue check-ins per day (with 1-click Undo and retroactive dating), manage draining & restorative templates, log instant library or one-off activities, start/finish/discard a single in-progress activity (with editable start/end times and auto-calculated duration on finish), manage reusable daily factors and log/copy single-day non-activity context entries, and review/edit/delete entries on `/today`, with Vitest coverage on all routes; full `pnpm test:e2e` suite (`01`–`04`) passes with persistence verified across page reloads; `docs/database-backup.md` is authored, linked from `README.md`, and its documented backup/restore procedure is verified against the Phase 1 database.

### Phase 1.5 (MVP Redesign): Activity Linked Fatigue Check-Ins, Expected Outcomes & Legacy Migration — ✅ Completed (2026-12-31)
> See [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md), [Phase 1.5 Stage 1 Completion Report](completion-reports/phase-1.5-stage-1-completion-report.md), and [Phase 1.5 Stage 2 Completion Report](completion-reports/phase-1.5-stage-2-completion-report.md) for full verification evidence.
- **Stage 1 Deliverables (✅ Completed):**
  - **Shared Contracts (`packages/shared`):** Expand `ActivityKind` to `'draining' | 'restorative' | 'neutral'` (expected outcome); drop `defaultImpact` and `impactLevel` (`1–5`) everywhere; add `ActivityCheckInInput` (`mode: 'new' | 'existing'`), `LinkedFatigueSummary`, `LinkedActivityRef`, and `createdFatigueEntryIds` response metadata.
  - **Database Migration (`apps/api/src/db/migrations/0002_...sql`):** Drop `activity_templates.default_impact` and `activity_logs.impact_level`; expand `kind` check constraints to include `'neutral'`; add `start_fatigue_entry_id` (`ON DELETE SET NULL`), `end_fatigue_entry_id` (`ON DELETE RESTRICT`), `chk_activity_logs_distinct_fatigue_entries`, and supporting indexes; apply Stage 1 `chk_activity_logs_status_fields` (preserving existing completed Phase 1 logs with `end_fatigue_entry_id IS NULL` while enforcing `end_fatigue_entry_id IS NULL` on `in_progress`).
  - **Fastify REST API (`apps/api`):** Update `activityTemplates`, `activityLogs` (transactional `POST /`, `POST /start`, `POST /:id/finish`, `PATCH /:id`, `DELETE /:id` preserving linked check-ins), and `fatigue` (`GET` returning `linkedActivities`, `DELETE` returning `409 FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END` when referenced as an ending check-in). Strictly require `endFatigueCheckIn` on all new completed logs and finishes, and reject clearing `endFatigueCheckIn` on completed logs.
  - **Web UI (`apps/web`):** Reusable `ActivityCheckInPicker` (`New 1–10` + optional Crash/PEM/note OR `Use existing check-in` from selected date); update `/` (`QuickActivityCard`, `InProgressActivityCard`, `FinishActivityModal`) with expected outcome `Draining | Restorative | Neutral`, optional start check-in, mandatory end check-in, and 1-click Undo deleting only `createdFatigueEntryIds`; update `/today` to display start→end fatigue summaries on activity cards AND subtle linked-activity tags on check-ins, plus calm `409` feedback when attempting to delete an ending check-in; update `/library` Activity Library tab (drop `defaultImpact`, add `Neutral`); temporary **Activity Migration** screen (`/migration`) used to backfill existing Phase 1 logs.
- **Stage 2 Deliverables (✅ Completed):**
  - After all live Phase 1 logs were backfilled (`0` unmigrated rows remaining), applied Drizzle migration `0003_phase15_activity_checkins_stage2.sql` hardening `chk_activity_logs_status_fields` to enforce `end_fatigue_entry_id IS NOT NULL` on all completed rows at the PostgreSQL level, retired `/migration` and `needsMigration`, and verified DB-level constraint rejection (`23514`) and full E2E (`01`–`04`).

### Phase 1.6 (MVP Enhancement): Retroactive Activity Ergonomics & Chronological Data Checker — ✅ Completed (2026-12-31)
> See [Phase 1.6 Completion Report](completion-reports/phase-1.6-completion-report.md) for full verification evidence and engineering notes.
- **Deliverables:**
  - **Database Migration & Shared Contracts:** Add `times_are_estimated BOOLEAN NOT NULL DEFAULT false` to `activity_logs` (with DB check constraint ensuring `times_are_estimated` is only `true` when `started_at IS NOT NULL`); expose `timesAreEstimated` in `packages/shared`, API responses/mutations, and future views/exports; enforce single-day `activity_date` bounds on `started_at` / `ended_at` in `Pacific/Auckland` (no midnight-crossing activities per FR-3 & FR-4).
  - **Auto-Calculated Duration Everywhere (No Manual Duration Input):** Remove the manual `Duration (min)` input from `QuickActivityCard`, `FinishActivityModal`, and activity edit modals. Whenever `started_at` and `ended_at` are entered on `activity_date`, compute and preview `duration_minutes` automatically (and send/persist `NULL` when start/end times are not both present). Consistently surface the `"Times are an estimate"` toggle wherever start and end times are entered or edited, and display calm estimated-time badges (e.g., `~14:00–15:30 (est.)`) on `/today` (and subsequently `/timeline`, `/data-check`, and PDF exports).
  - **Chronological Data Checker (`/data-check`):** Add `GET /api/v1/data-checks/chronology` (and `chronologyCheck` service) detecting out-of-order chronological issues—especially activities linked to out-of-order fatigue check-ins (start check-in after end check-in, check-in date/time disagreeing with activity date/start/end), overlapping completed activities, and internal date/time-of-day/midnight-crossing mismatches. Add top-level **Data Check** (`/data-check`) page to the sidebar displaying flagged anomalies (with `times_are_estimated` context) and direct inline **Edit** modals for both activities and check-ins so users can fix issues in place (keeping `/` strictly free of banners per FR-7).
  - **Automated Verification:** Update unit/integration tests and `03-activities-and-library.spec.ts` for auto-calculated duration, single-day validation, and `times_are_estimated`; add Playwright spec `05-data-check.spec.ts`.
- **Exit Criteria:** No activity form exposes or requires manual duration entry; start/end times on `activity_date` automatically calculate duration everywhere and reject midnight crossings; `"Times are an estimate"` saves, displays calmly, and persists across reloads; `/data-check` reliably surfaces out-of-order linked check-ins and overlapping activities and lets the user edit and clear them in place; full `pnpm test:e2e` suite (`01`–`05`) passes.

### Phase 2 (MVP): Strictly Single-Day Upcoming Events & Post-Event Conversion — ✅ Completed (2027-01-01)
> See [Phase 2 Completion Report](completion-reports/phase-2-completion-report.md) for full verification evidence and engineering notes.
- **Deliverables:** Full schema & API for strictly single-day `upcoming_events` (`event_date`, expected outcome `kind` [`draining | restorative | neutral`], optional `start_time` & `activity_template_id`, no `end_date` and no `expected_impact`) + transactional `POST /api/v1/events/:id/convert` (accepting optional `startFatigueCheckIn`, mandatory `endFatigueCheckIn`, optional same-day `startedAt`/`endedAt` with automatic duration calculation and `timesAreEstimated`, and no manual duration entry). Build **Upcoming Events** tab, **Today** (`/today`) "Coming Up" preview, and gentle post-event conversion banner/modal triggered strictly after `event_date < today` (confirming expected outcome `kind` and recording/attaching start & end fatigue check-ins — never shown on `/`). Add Playwright spec `06-events-and-conversion.spec.ts`.
- **Exit Criteria:** Events scheduled for *today* do not prematurely prompt conversion; strictly past single-day events prompt cleanly for conversion on `/today` and `/library` (while `/` stays logging-only); converting atomically logs a completed activity with its linked fatigue check-in(s) (and auto-calculated duration + optional `timesAreEstimated` when times are supplied) and prevents duplicate conversion; full `pnpm test:e2e` suite (`01`–`06`) passes.

### Phase 3 (MVP Completion): Unified Timeline, Settings, One-Way JSON/CSV Export, Backup Verification & AI Read-Only Access — ✅ Completed (2027-01-01)
> See [Phase 3 Completion Report](completion-reports/phase-3-completion-report.md) for full verification evidence, isolated backup/restore round-trip results, and live read-only SQL/JSON checks.
- **Deliverables:** `v_unified_timeline` (including `daily_context_entries` alongside check-ins, completed activities with `times_are_estimated`, and upcoming events) in `views.sql` and `/api/v1/timeline`; **Timeline** page (Day/Week chronological view with day-level Daily Context pills, estimated-time indicators, and inline edit/add/delete); **Settings & Data** page (theme toggle, read-only `Pacific/Auckland` / `en-NZ` timezone & locale indicator, one-way **Export JSON / CSV** clearly distinguishing `pg_dump` restore from exports, and backup quick reference pointing to `docs/database-backup.md`); `/api/v1/export/json` & `/api/v1/export/csv` (`fatigue_entries`, `activity_logs` including `times_are_estimated`, `daily_context_entries`, `upcoming_events`); Playwright specs `07-timeline.spec.ts` and `08-settings-and-export.spec.ts`; verified `backup-db.ps1` / `restore-db.ps1` (`--no-owner` + `fatigue_readonly` grant verification) full round-trip test (updating `docs/database-backup.md` if anything changed across Phases 1.6–3); and verified Antigravity ad-hoc read-only SQL/JSON access over collected MVP data.
- **Exit Criteria:** Full MVP is complete and ready for daily personal data collection; Timeline renders day-level context, check-ins, completed activities, and upcoming events neutrally; full backup → reset volume → restore succeeds with zero data loss and intact `fatigue_readonly` grants; one-way JSON & CSV exports download cleanly (including daily context and `times_are_estimated`); Antigravity can query `fatigue_readonly` and `/api/v1/export/json`; full `pnpm test:e2e` suite (`01`–`08`) passes against freshly rebuilt production containers.

### Phase 3.1 (MVP Enhancement): Graphical Single-Day Timeline View — ✅ Completed (2027-01-01)
> See [Phase 3.1 Completion Report](completion-reports/phase-3.1-completion-report.md) for full verification evidence and design notes.
- **Purpose:** Enhance `/timeline` with a calm, single-day intra-day graphical view alongside the existing chronological list view so the user can visually see how fatigue levels (`1–10`) move across a day (`00:00–24:00`) in direct alignment with completed activities and day-level context factors—without waiting for Phase 5's multi-day statistical analytics.
- **Zero Backend / Schema Changes:** Reuses the existing `GET /api/v1/timeline?from=YYYY-MM-DD&to=YYYY-MM-DD` endpoint and payload (`dailyContext`, `fatigueEntries` with `occurredAt` and `linkedActivities`, completed `activities` with `startedAt`, `endedAt`, `timesAreEstimated`, `kind`, and linked start/end fatigue summaries). No new Drizzle migrations or API routes are required.
- **Deliverables:**
  - **Timeline Header Toggle & Mode Rules (`apps/web/src/pages/TimelinePage.tsx`):** Add a persistent `List | Chart` segmented toggle in the `/timeline` header at all times, defaulting to `List`. Hide the `Day | 7-Day Week` mode selector while in `Chart` mode (it applies strictly to `List` mode and does not affect `Chart` mode). In `Chart` mode, date navigation (`Prev` / `Today` / `Next` / date picker) steps single calendar days around `anchorDate` (preserving `anchorDate` when switching between `List` and `Chart`).
  - **Single-Day Graphical Chart Component (`apps/web/src/components/TimelineDayChart.tsx` + pure layout/time helpers):**
    - **Y-Axis & Visual Zones:** Fixed `1–10` fatigue scale with subtle, low-glare horizontal background bands for low (`1–3`), moderate (`4–6`), and high (`7–10`) fatigue (visual aid only — no Phase 5 crash thresholds or rolling baselines).
    - **X-Axis:** Fixed full-day `00:00–24:00` (`Pacific/Auckland` 24-hour local wall-clock time, `en-NZ` formatting, DST-safe) on every day so different days share an identical horizontal scale.
    - **Fatigue Check-Ins Curve:** Plots all timed fatigue check-ins (`occurredAt !== null`) on the selected day connected sequentially by a line + point markers (never plotting `0` for unlogged hours/days).
    - **Aligned Activity Swimlane + Subtle Vertical Shading:** Shared-X-axis activity swimlane directly beneath the fatigue curve plotting completed activities color-coded by expected outcome (`draining` | `restorative` | `neutral`): horizontal bars spanning `startedAt → endedAt` (dashed outline/cue when `timesAreEstimated = true`), distinct point/pin markers when only `startedAt` is set, clean multi-row stacking for overlapping activities, plus subtle vertical translucent bands projecting up into the fatigue plot behind the curve. In-progress activities remain excluded.
    - **Day-Level Context & Untimed Entries:** Display day-level Daily Context badges (e.g., `Illness`, `High stress`) across the top of the chart. Keep untimed check-ins (`occurredAt === null`) and untimed completed activities (`startedAt === null`) off the clock X-axis, summarizing them in a subtle **"Untimed entries"** strip directly below the chart (with a quick link/button to switch to List view).
    - **Rich Hover Tooltips & Theme Tokens:** Interactive hover tooltips for fatigue points (score, clock time, linked-activity tags, notes) and activities (name, expected outcome, time range + `est.` badge, auto-calculated duration, start→end fatigue summary, category, notes); full calm light-mode and dark-mode token support. Editing/deleting and upcoming events remain in `List` view.
  - **Automated Verification:** Pure Vitest unit tests (`apps/web`) covering `Pacific/Auckland` time-to-axis conversion (including NZST/NZDT DST boundaries), overlapping activity swimlane row-packing, and timed vs. untimed partitioning; extend Playwright spec `07-timeline.spec.ts` to verify `List | Chart` toggling, hiding `Day | 7-Day Week` in `Chart` mode, fixed `00:00–24:00` chart rendering, activity swimlane bars (`est.` dashed styling + overlap stacking), Daily Context badges, hover tooltips, `"Untimed entries"` strip, empty-day state, and strict runtime hygiene.
- **Exit Criteria:** `/timeline` defaults to `List`, switches cleanly between `List` and single-day `Chart` while keeping `Day | 7-Day Week` visible only in `List` mode; timed fatigue check-ins and completed activities plot accurately on the shared `00:00–24:00` `Pacific/Auckland` scale with subtle `1–3` / `4–6` / `7–10` zone bands, vertical activity shading, Daily Context badges, hover tooltips, and an `"Untimed entries"` strip for untimed records; `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm build`, and full `pnpm test:e2e` (`01`–`08`) pass against freshly rebuilt test containers with zero console/page/network errors.

### Phase 4 (Pre-Analytics Print Export): Printable A4 Weekly PDF Export
- **Purpose:** Enable printing a configurable multi-week range of fatigue, activity, and daily-context logs onto physical **A4 paper** (`210mm × 297mm`, the sole required paper size) so the user can analyze real personal data on paper **before** designing Phase 5's automated analytics.
- **Deliverables:** Backend PDF generation service (`apps/api/src/services/exportPdf.ts`, using a lightweight pure-JS PDF library such as `pdfkit` inside `apps/api`) and `GET /api/v1/export/pdf` accepting a start date (`startDate`, anchored to its `en-NZ` Monday-start week) and week count (`weeks`) to produce a single downloadable `.pdf` with each week formatted cleanly onto dedicated A4 page(s) in an ink-friendly print layout (content and visual presentation remain iterative, starting with daily fatigue check-ins, completed activities with expected outcome, times + `est.` badge, auto-calculated duration, and start→end fatigue levels, daily context factors, optional daily summary stats, and space for handwritten notes); UI export controls on **Settings & Data** (and optionally **Timeline**) to choose start date + number of weeks and download the PDF; unit/integration verification of PDF generation & headers (`application/pdf`, `Content-Disposition: attachment`); Playwright spec `09-pdf-export.spec.ts`.
- **Exit Criteria:** Selecting a start date and number of weeks downloads a valid multi-week A4 `.pdf` containing dedicated page(s) per Monday–Sunday `en-NZ` week with accurate fatigue, activity (including `est.` indicators), and daily-context data; full `pnpm test:e2e` suite (`01`–`09`) passes against freshly rebuilt production containers.

### Phase 5 (Post-MVP): Pattern Discovery & Analytics *(Design Deferred Until Real Data & Paper A4 Analysis Exist)*
- **Prerequisite Design Pass:** Once sufficient real-world fatigue, activity, and daily context logs have been collected in MVP and reviewed via both physical A4 printouts (Phase 4) and Google Antigravity SQL/JSON exploration, finalize exact analytical definitions before implementing Phase 5—specifically: rolling baseline window semantics (calendar days vs. logged days), apples-to-apples crash spike formula, canonical template/ad-hoc grouping and same-day deduplication, restorative recovery metric framing (`D+1 − D+0` vs. baseline), confounder-exclusion window semantics for daily context factors (e.g., excluding illness days on day `D` vs. `D..D+3`), and Settings analytical controls (`crashFatigueThreshold`, `crashSpikeDelta`, `baselineWindowDays`).
- **Deliverables:** Phase 5 Drizzle migration adding finalized analytical preference columns (e.g., `crash_fatigue_threshold`, `crash_spike_delta`, `baseline_window_days`) to `user_settings`; finalized analytical SQL views in `views.sql` (including `v_daily_context_summary` and confounder-aware lag views), `/api/v1/analytics/trends` (with day-level context factor annotations), `/api/v1/analytics/triggers` (with confounder filtering), `daily_summary` CSV dataset, `/patterns` page (multi-day aggregated 7d/30d/90d fatigue trend charts with rolling baselines, crash markers, and factor annotations — complementing Phase 3.1's single-day intra-day chart on `/timeline` — plus time-of-day profile and lag analysis with confounder filters), Phase 5 analytical controls in `/settings`, deterministic multi-day E2E fixture seeders, and Playwright spec `10-patterns-analytics.spec.ts`.
- **Exit Criteria:** All finalized analytical rules (including day-level context annotations and confounder filtering) are verified with deterministic fixture datasets in both Vitest and Playwright UI assertions (`10-patterns-analytics.spec.ts`) and match PostgreSQL view outputs via `fatigue_readonly`; complete `pnpm test:e2e` suite (`01`–`10`) passes against freshly rebuilt production containers.

### Phase 6 (Quality Hardening): Full Test Audit
- **Purpose:** Conducted only once all feature implementation (Phases 0–5) is complete, ensuring test coverage across unit, integration, and Playwright E2E layers is high and acts as a reliable safety net before final code review.
- **Note:** Exact audit criteria, coverage targets, and gap-remediation scope will be decided when Phase 6 begins.

### Phase 7 (Final Phase): Comprehensive Code Review
- **Purpose:** Conducted after Phase 6 (Full Test Audit) to perform a holistic end-to-end review of architecture, invariants, code quality, maintainability, and documentation across the completed codebase, protected by the hardened test suite.
- **Note:** Exact review checklist, findings handling, and refactoring scope will be decided when Phase 7 begins.
