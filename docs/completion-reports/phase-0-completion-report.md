# Phase 0 Completion Report — Project Scaffolding & Vertical Slice ("Walking Skeleton")

- **Date Completed:** 2026-12-31
- **Status:** Complete (all exit criteria verified)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Next Phase:** Phase 1 (MVP) — Core Daily Logging (Fatigue Check-Ins, Activity Library/Logs & Daily Context)

---

## 1. Executive Summary

Phase 0 stood up the complete end-to-end "walking skeleton" for Fatigue Manager: a strictly typed pnpm TypeScript monorepo (`packages/shared`, `apps/api`, `apps/web`), dual Docker Compose stacks separating daily personal data (`docker-compose.yml` on `127.0.0.1:8080`) from ephemeral verification/E2E runs (`docker-compose.test.yml` under `-p fatigue-e2e` on `127.0.0.1:8081` and `127.0.0.1:5433`), a containerized Playwright E2E harness with strict runtime hygiene, binary-safe Windows PowerShell operational scripts, and a human-friendly daily production usage guide (`docs/usage-guide.md`).

Every Phase 0 quality gate—build, strict TypeScript typechecking, ESLint/Prettier, unit tests, PostgreSQL 18 integration tests, containerized Playwright E2E tests, daily-use stack startup, `fatigue_readonly` role enforcement, and a full `pg_dump`/`pg_restore` round trip—passed cleanly.

---

## 2. Deliverables Implemented

### 2.1 Root Monorepo & Governance
- `AGENTS.md` — Antigravity instructions, hard architectural invariants, verification commands, and tiered E2E cadence
- `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`
- `.env.example`, local `.env` (git-ignored), `.gitignore`, `.gitattributes`, `.dockerignore`, `backups/.gitkeep`

### 2.2 Shared Contracts & NZ Locale/Timezone Package (`packages/shared`)
- Zero-framework package (`zod` runtime dependency only)
- Domain enums (`TimeOfDay`, `ActivityKind`, `ActivityLogStatus`, `EventStatus`, `Theme`)
- Fixed New Zealand constants (`APP_TIMEZONE = 'Pacific/Auckland'`, `APP_LOCALE = 'en-NZ'`) and DST-safe formatting/date/time-of-day helpers (`formatDateHeader`, `formatDateLong`, `formatDateNumeric`, `formatTime24h`, `formatNumber`, `getNzDateString`, `getNzTimeParts`, `addCalendarDays`, `getStartOfNzWeek`, `deriveTimeOfDay`)
- Baseline Zod schemas (`IsoDateSchema`, `IsoDateTimeSchema`, `UuidSchema`, `ApiErrorEnvelopeSchema`, `HealthResponseSchema`, `UserSettingsSchema`, `FatigueEntrySchema` + create/update inputs)
- Unit tests (`nz-dates.test.ts`, `schemas.test.ts`) covering NZST ↔ NZDT spring-forward (23-hour day) and fall-back (25-hour day) transitions, UTC-vs-NZ midnight boundaries, Monday-start NZ weeks, and day-first `en-NZ` formatting

### 2.3 PostgreSQL 18 & Fastify API (`infra/postgres/` & `apps/api`)
- `infra/postgres/init/01-create-readonly-role.sh` — sets `ALTER DATABASE ... SET timezone TO 'Pacific/Auckland'`, creates `fatigue_readonly`, grants `SELECT`-only access (including default privileges for tables/sequences created by `fatigue_app`), and revokes `CREATE` on `public`
- Drizzle schema (`apps/api/src/db/schema.ts`) and versioned initial migration (`0000_phase0_init.sql`) creating `set_updated_at()`, singleton `user_settings` (`theme` only in MVP), and `fatigue_entries` (with string-typed `DATE`, CHECK constraints, and indexes)
- Idempotent `apps/api/src/db/views.sql` and startup runner (`apps/api/src/db/migrate.ts`) implementing view-drop (`CASCADE`) → Drizzle migrate → `views.sql` (reapplying `fatigue_readonly` `SELECT` grants)
- Fastify 5 + `fastify-type-provider-zod` + `@fastify/swagger` (OpenAPI 3.1.0 at `/api/v1/openapi.json` and Swagger UI at `/api/docs`) + `/api/v1/health` + standardized `{ error: { code, message, details? } }` error handler
- Multi-stage `node:22-alpine` + `tzdata` `apps/api/Dockerfile` and `apps/api/scripts/copy-db-assets.mjs`
- Unit tests (`helpers.test.ts`) and DB-backed Fastify `.inject()` integration suite (`phase0.integration.test.ts`) with a hard `_test` database-name guard

### 2.4 React Web Shell & Nginx (`apps/web`)
- Calm light/dark design tokens (`apps/web/src/styles/index.css`) and `<html lang="en-NZ">`
- Persistent desktop sidebar with all 5 MVP routes (`/`, `/today`, `/timeline`, `/library`, `/settings`) and Light/Dark theme toggle
- Logging-only default `/` page (`LogPage.tsx`) displaying day-first `en-NZ` date header, Quick Fatigue and Quick Activity shells, and a collapsed-by-default Daily Context disclosure toggle (zero feeds, upcoming events, or banners per FR-7)
- `SettingsPage.tsx` showing fixed `Pacific/Auckland` / `en-NZ` metadata and live `/api/v1/health` status via TanStack Query
- `apps/web/nginx.conf` serving `Cache-Control: no-store, no-cache, must-revalidate` on `index.html` and SPA fallback routes, immutable caching on `/assets/*`, and reverse-proxying `/api/*` to `http://api:3001`
- Multi-stage `node:22-alpine` → `nginx:alpine` + `tzdata` `apps/web/Dockerfile` and React Testing Library unit tests (`App.test.tsx`)

### 2.5 Dual Docker Compose Stacks, Containerized Playwright E2E, Operational Scripts & Usage Guide
- `docker-compose.yml` (`fatigue-manager`, `127.0.0.1:8080`, `fatigue_pgdata:/var/lib/postgresql`, explicit healthchecks on `postgres`, `api`, `web`)
- `docker-compose.test.yml` (`-p fatigue-e2e`, `tmpfs` `/var/lib/postgresql`, `fatigue_manager_test`, `127.0.0.1:5433`, `127.0.0.1:8081`, zero reference to `fatigue_pgdata`)
- `tests/e2e/` containerized Playwright runner (`mcr.microsoft.com/playwright:v1.66.1-noble`, `@playwright/test@1.66.1`, Chromium desktop `1440×900`, `Pacific/Auckland`, `en-NZ`), per-test DB reset guard, strict runtime hygiene fixture, and `01-smoke-and-shell.spec.ts`
- Windows PowerShell 5.1 scripts: `scripts/backup-db.ps1`, `scripts/restore-db.ps1`, `scripts/query-readonly.ps1`, `scripts/run-integration.ps1`, `scripts/run-e2e.ps1`
- [Daily Production Usage Guide](../usage-guide.md) (`docs/usage-guide.md`, linked from `README.md` and `AGENTS.md`) — plain-language guide covering quick-start commands, starting/stopping/updating the daily stack, health checks and logs, binary-safe backups/restores, read-only SQL queries, production vs. test stack separation, and Windows troubleshooting

---

## 3. Deviations from the Original Design

| # | Area | Original Design | Implemented in Phase 0 | Rationale |
|---|---|---|---|---|
| **1** | **PostgreSQL Version & Volume Path** | `postgres:16-alpine` (or `17-alpine`) mounting `/var/lib/postgresql/data` | **`postgres:18-alpine`** (PostgreSQL 18.7) mounting **`/var/lib/postgresql`** (for both `fatigue_pgdata` and test `tmpfs`) | User requested PostgreSQL 18 to stay on the current major version. PostgreSQL 18 official Docker images moved `PGDATA` to `/var/lib/postgresql/18/docker` and shifted the `VOLUME` target to `/var/lib/postgresql`. |
| **2** | **Playwright Internal Base URL** | `E2E_BASE_URL=http://web` targeting the `web` service name directly | Added Docker network alias **`fatigue-web`** on the `web` service and set **`E2E_BASE_URL=http://fatigue-web`** | Chromium 161 (bundled in Playwright `1.66.1`) HSTS-upgrades bare `http://web/` requests to `https://web/`, causing `ERR_CONNECTION_REFUSED` on port 443. Using the `fatigue-web` alias keeps the `web` service name unchanged while allowing plain HTTP on `fatigue-e2e-net`. |
| **3** | **Playwright Runner Execution Pattern** | `scripts/run-e2e.ps1` using `docker compose ... up --build --abort-on-container-exit --exit-code-from playwright` | Starts `web` stack with `up -d --wait [--build] web`, builds `playwright` when needed, runs `docker compose ... run --rm playwright npx playwright test [Spec]`, dumps `api`/`postgres` logs on failure, and tears down with `down -v` in `finally`. Also bind-mounts `specs/`, `fixtures/`, and `playwright.config.ts` read-only. | Cleanly forwards `-Spec` arguments for targeted runs, captures backend logs before teardown on failure, and makes `-NoBuild` test iteration instant without rebuilding the Playwright image. |
| **4** | **pnpm 12 & Windows Host Ergonomics** | Generic pnpm workspace spec without pnpm 12 build-policy or Windows shell-policy details | Pinned `packageManager: "pnpm@12.31.0"` via Corepack; added `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml`; kept `tests/e2e` standalone outside `pnpm-workspace.yaml`; invoked `scripts/*.ps1` via `powershell -NoProfile -ExecutionPolicy Bypass -File ...`; added `.gitattributes` (enforcing `LF` on `*.sh`, `*.sql`, `*.conf`) and `.dockerignore`. | pnpm 12 replaces deprecated `onlyBuiltDependencies` with `allowBuilds` and fails on unapproved build scripts (`esbuild`); Windows PowerShell 5.1 ExecutionPolicy blocks unsigned `.ps1` shims; `.gitattributes` prevents CRLF errors in Alpine shell init scripts; `.dockerignore` prevents host `node_modules` symlinks from breaking Docker builds. |
| **5** | **Dependency Generations & TS Compiler Flags** | Unpinned versions; suggested `exactOptionalPropertyTypes` "(where practical)" | Standardized on Zod v4 (`^4.2.0`), Fastify v5 (`^5.3.2`), `fastify-type-provider-zod@^6.1.0`, Drizzle ORM `^0.44.0`, React 19, Vite 7 (`^7.3.0`), Tailwind CSS v4 (`@tailwindcss/vite`), `@playwright/test@1.66.1`. Enabled `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch` (omitting `exactOptionalPropertyTypes` for Zod/Fastify/React ergonomics). Added `apps/api/scripts/copy-db-assets.mjs` for cross-platform build copying of SQL migrations and `views.sql`. | Aligns on current compatible major versions (resolving a Vite 6 vs. Vitest/Vite 7 plugin type mismatch) and keeps compiled `dist/db/` self-contained on both Windows and Linux. |
| **6** | **Nginx `no-store` & Prettier Scope** | `no-store` noted on `index.html`; Prettier checked all files | Applied `Cache-Control: no-store, no-cache, must-revalidate` to both `location = /index.html` and `location /` (SPA fallback) in `nginx.conf`; added `*.md` to `.prettierignore`. | Nginx does not inherit `add_header` into nested/fallback blocks unless specified on the matched location, so adding it to `location /` guarantees `GET /` and deep-link reloads never serve stale HTML. Ignoring `*.md` in Prettier avoids reformatting curated documentation tables. |

---

## 4. Verification Summary

All Phase 0 exit criteria were verified directly:

| Verification Gate | Command / Check | Result |
|---|---|---|
| Production Build | `pnpm build` (`@fatigue/shared`, `@fatigue/api`, `@fatigue/web`) | **Passed** |
| Strict TypeScript | `pnpm typecheck` across all 3 packages | **Passed** |
| Lint & Formatting | `pnpm lint` (`eslint . && prettier --check .`) | **Passed** |
| Unit Tests (No DB) | `pnpm test:unit` | **Passed** (15/15: shared 11, api 2, web 2) |
| Integration Tests (Ephemeral PG 18) | `pnpm test:integration` (`127.0.0.1:5433/fatigue_manager_test`) | **Passed** (8/8: idempotent migrations, `Pacific/Auckland` DB TZ, `/api/v1/health`, OpenAPI 3.1, error envelope, singleton + `set_updated_at()`, string `DATE`, `fatigue_readonly` SELECT ok / INSERT denied) |
| Containerized Playwright E2E | `pnpm test:e2e` (fresh `--build` against isolated `fatigue-e2e`) | **Passed** (3/3 in `01-smoke-and-shell.spec.ts`, zero console/page/network errors) |
| Daily-Use Stack (`127.0.0.1:8080`) | `docker compose up --build -d --wait` + HTTP probes | **Passed** (`GET /` → `200` + `Cache-Control: no-store, no-cache, must-revalidate`; `GET /api/v1/health` → `200 {"status":"ok","db":"connected"}`) |
| Read-Only Role on Prod Stack | `scripts/query-readonly.ps1` (`SELECT` + `INSERT`) | **Passed** (`SELECT` returned `user_settings`; `INSERT` denied with `permission denied`) |
| Backup & Restore Round Trip | `scripts/backup-db.ps1` → `scripts/restore-db.ps1` | **Passed** (9,463-byte custom-format `.dump` via `docker compose cp`, `api` stop/start, `pg_restore --clean --if-exists --no-owner`, `fatigue_readonly` grants & row counts verified, post-restore `/api/v1/health` `200`) |

---

## 5. Readiness for Phase 1

The walking skeleton and automated test harness are fully operational. Phase 1 can immediately build on this foundation to add:
- Versioned Drizzle migration for `activity_templates`, `activity_logs` (with single-active `in_progress` constraint), `daily_factor_templates`, and `daily_context_entries`
- Full Phase 1 CRUD, Start/Finish/Discard, and `copy-from-previous-day` API routes and integration tests
- Interactive **Log** (`/`), **Today** (`/today`), and **Activity Library / Daily Factors** (`/library`) UI
- Playwright specs `02-fatigue-checkins.spec.ts`, `03-activities-and-library.spec.ts`, and `04-daily-context.spec.ts`
- Dedicated operational backup & restore guide (`docs/database-backup.md`, linked from `README.md`)
