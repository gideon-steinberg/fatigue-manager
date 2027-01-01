# Fatigue Manager — System Architecture

> **Status:** Architecture Baseline  
> **Scope:** Local-only, Dockerized, single-user TypeScript application with PostgreSQL and AI-accessible analytics.

---

## 1. Architectural Overview

Fatigue Manager uses a clean, three-container local architecture orchestrated by Docker Compose:

1. **Web UI (`web`)** — A React + TypeScript single-page application (built with Vite) served by Nginx on `http://127.0.0.1:8080`. Nginx also reverse-proxies `/api/*` requests to the API container so the browser interacts with a single origin with zero CORS complexity.
2. **Backend API (`api`)** — A Fastify + TypeScript REST API providing strict schema validation (Zod), auto-generated OpenAPI 3.1 documentation, chronological data checks, CSV/JSON/printable A4 PDF exports, analytics endpoints (Phase 5), and database access via Drizzle ORM.
3. **Database (`postgres`)** — PostgreSQL 18 storing all personal logs on a persistent named Docker volume, exposing a dedicated read-only SQL role (`fatigue_readonly`) and analytical views for both the API and ad-hoc Google Antigravity queries.

### Container & Interaction Diagram

```mermaid
flowchart TB
    User["User (Desktop Google Chrome)"]
    AGY["Google Antigravity (Ad-Hoc Analysis)"]

    subgraph DockerHost["Local Machine (127.0.0.1 Only)"]
        subgraph ComposeNet["Docker Network: fatigue-net"]
            Web["web container\nNginx + Vite React SPA\n127.0.0.1:8080"]
            Api["api container\nFastify + TypeScript + Drizzle\n(internal :3001, proxied via /api)"]
            Db[("postgres container\nPostgreSQL 18\nApp Role + fatigue_readonly Role\nAnalytical SQL Views")]
        end
        PgVol[("Named Volume:\nfatigue_pgdata")]
        BackupDir["Host Directory:\n./backups/"]
    end

    User -->|"HTTP (localhost:8080)"| Web
    Web -->|"Reverse Proxy (/api/*)"| Api
    Api -->|"SQL (fatigue_app role)"| Db
    Db --- PgVol
    Db -.->|"pg_dump / pg_restore"| BackupDir

    AGY -->|"1. REST API / OpenAPI / JSON Export"| Web
    AGY -->|"2. Read-Only SQL via docker compose exec\n(fatigue_readonly role)"| Db
```

---

## 2. Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| **Language** | TypeScript (strict mode) | Single language across frontend, backend, and shared contracts; dramatically reduces drift in an AI-authored codebase. |
| **Workspace** | pnpm (or npm) Workspaces | Lightweight monorepo (`apps/web`, `apps/api`, `packages/shared`) with zero extra build-system ceremony. |
| **Frontend** | React + Vite + React Router | Fast builds, predictable client-side architecture, no SSR/caching complexity. |
| **Frontend State & Fetching** | TanStack Query | Declarative server-state caching, optimistic updates for snappy check-ins, clean invalidation across timeline/charts. |
| **Styling & Charts** | Tailwind CSS + Recharts / Synchronized SVG Charts | Utility styling makes calm light/dark themes easy to maintain; Recharts and synchronized SVG layouts handle both Phase 3.1's single-day intra-day fatigue + activity swimlane chart and Phase 5's multi-day trend & lag visualizations cleanly in React. |
| **Backend API** | Fastify + `fastify-type-provider-zod` + pure-JS PDF generator (e.g., `pdfkit` in Phase 4) | Native TypeScript ergonomics, automatic runtime validation, automatic OpenAPI 3.1 generation (`@fastify/swagger`), and server-side multi-week A4 PDF generation without adding headless Chromium to the `api` container. |
| **Validation & Contracts** | Zod (in `packages/shared`) | Shared request/response schemas and domain enums used by both API validation and UI forms. |
| **Database & ORM** | PostgreSQL + Drizzle ORM | Relational integrity, window functions for rolling baselines & lag analysis, SQL-first TypeScript schema, clean SQL migrations without native binary engine issues in Docker. |
| **Testing** | Vitest + Fastify `.inject()` + Testing Library + **Playwright (Dockerized Chromium)** | Fast unit/API verification plus containerized Playwright E2E tests against an isolated ephemeral Docker stack so Antigravity can validate real full-stack browser behavior without touching personal data. |

*(See [ADR-001](adrs/001-tech-stack-vite-react-fastify.md), [ADR-002](adrs/002-postgres-drizzle-and-sql-views.md), and [ADR-005](adrs/005-containerized-playwright-e2e-testing.md) for detailed trade-off comparisons, and [Testing & E2E](testing-and-e2e.md) for the full Playwright specification.)*

---

## 3. Application Layering

### 3.1 Monorepo Package Boundaries

```mermaid
flowchart LR
    Shared["packages/shared\n- Zod schemas & DTOs\n- Domain enums & constants (Pacific/Auckland, en-NZ)\n- Pure helpers (crash rules, DST-safe NZ date buckets)"]
    Api["apps/api\n- Fastify routes & plugins\n- Domain services\n- Drizzle schema & SQL migrations\n- Analytics & export services"]
    Web["apps/web\n- React pages & components\n- TanStack Query API client\n- Calm light/dark design tokens\n- Timeline & chart visualizations"]

    Api --> Shared
    Web --> Shared
```

- **`packages/shared`** has zero runtime framework dependencies (only `zod`). Both `apps/api` and `apps/web` import domain types, validation rules (e.g., fatigue `1–10`, `ActivityCheckInInput`, expected outcome `draining | restorative | neutral`), fixed NZ timezone/locale constants (`APP_TIMEZONE = 'Pacific/Auckland'`, `APP_LOCALE = 'en-NZ'`), DST-safe date/time helpers, and enums from here.
- **`apps/api`** is organized into thin HTTP route handlers, domain services, and repository/query modules so business logic (such as converting an upcoming event into an activity log or computing lag correlations) can be unit- and integration-tested cleanly.
- **`apps/web`** never accesses PostgreSQL directly; it communicates exclusively through typed `/api/v1/*` endpoints.

### 3.2 Key Data Flows

#### A. Quick Fatigue Check-In (Default `/` Log Screen)
1. On the distraction-free default **Log** screen (`/`), user taps a fatigue score (`1–10`), optionally adjusts `entryDate`/time or adds a short note, and clicks **Save**.
2. `web` sends `POST /api/v1/fatigue-entries` with `fatigueLevel`, optional `entryDate` (source of truth, defaulting to today in `Pacific/Auckland`), optional `occurredAt`, and `notes`. The server stamps `recorded_at` as an audit timestamp recording when the check-in was entered (allowing valid disagreement with retroactive `entry_date`; see [ADR-002](adrs/002-postgres-drizzle-and-sql-views.md)).
3. `api` validates the payload via the shared Zod schema, inserts into `fatigue_entries`, and returns the created record.
4. `web` invalidates TanStack Query caches for Today, Timeline, Trends, and Crash Analysis so all views reflect the new check-in immediately.

#### B. Start Now → Finish Later Activity Flow (Default `/` Log Screen)
1. On `/`, user picks a library template or enters an ad-hoc activity + expected outcome (`draining | restorative | neutral`), optionally records a new starting fatigue check-in (`1–10`) or attaches an existing check-in, and clicks **Start Activity**.
2. `web` sends `POST /api/v1/activity-logs/start`; `api` runs a transaction that creates any inline `fatigue_entries` row and inserts a row into `activity_logs` with `status = 'in_progress'`, exact `started_at`, optional `start_fatigue_entry_id`, and `end_fatigue_entry_id = NULL` (PostgreSQL's partial unique index guarantees at most one active `in_progress` row at a time, returning `409 Conflict` if one already exists).
3. The default **Log** screen renders a calm in-progress card showing only the start time (e.g., `Started 14:20`, plus starting fatigue if recorded; no ticking timer).
4. Later, user clicks **Finish Activity**, adjusts same-day `started_at`/`ended_at` if needed (with `ended_at` defaulting to now, duration automatically calculated with no manual duration field, and `"Times are an estimate"` available if times are approximate), optionally adds/edits the starting fatigue check-in, records or attaches the **mandatory ending fatigue check-in** (`1–10`), and submits `POST /api/v1/activity-logs/:id/finish` — atomically creating any new check-in row(s) and transitioning the activity to `status = 'completed'` so it enters Today, Timeline, PDF exports, and (in Phase 5) Analytics. (Or user clicks **Discard**, calling `DELETE /api/v1/activity-logs/:id`, which removes the activity while keeping any linked starting check-in as a standalone `fatigue_entries` row.)

#### C. Daily Context Quick-Add & Copy from Yesterday (Default `/` Log Screen, `/today`, `/timeline`)
1. On `/`, a compact, collapsed-by-default **Daily Context** strip expands inline to pick a reusable factor template (`daily_factor_templates`, e.g., `Illness` or `High stress`) or type a one-off label plus optional notes (no severity rating), sending `POST /api/v1/daily-context` for a single New Zealand calendar date (`entryDate`).
2. For ongoing multi-day conditions (such as a multi-day illness), clicking **Copy from yesterday** sends `POST /api/v1/daily-context/copy-from-previous-day`, idempotently copying yesterday's entries into today while skipping factors already present on today's date.
3. Day-level context entries appear as pills/items on `/today` and `/timeline`, are included in `v_unified_timeline`, JSON/CSV exports, and Phase 4 A4 PDF exports, and feed Phase 5 trend-chart annotations and confounder filtering.

#### D. Post-Event Conversion to Activity Log (`/today` & `/library`)
1. User views past single-day `upcoming_events` whose `event_date < today` (in `Pacific/Auckland`) and `status = 'upcoming'` on the review-only **Today** screen (`/today`) or Events tab.
2. User clicks **Log as Activity**, confirming/adjusting expected outcome `kind` (`draining | restorative | neutral`), optionally recording or attaching a starting fatigue check-in, recording or attaching the mandatory ending fatigue check-in (`1–10`), and setting optional same-day start/end times (automatically calculating duration, with `"Times are an estimate"` available) or `notes`.
3. `web` sends `POST /api/v1/events/:id/convert`.
4. `api` runs a **single PostgreSQL transaction**:
   - Verifies the event is still `status = 'upcoming'` (returning `409 Conflict` if already converted, cancelled, or dismissed)
   - Creates any inline `fatigue_entries` row(s) and verifies any attached existing check-in IDs
   - Inserts a new completed row into `activity_logs` (`status = 'completed'`, `source_event_id = :id`, `start_fatigue_entry_id`, `end_fatigue_entry_id`, carrying forward `upcoming_events.start_time` into `started_at` when not explicitly overridden)
   - Updates `upcoming_events.status = 'converted'`
5. The event now feeds directly into Today, Timeline, PDF exports, and (in Phase 5) analytical views without duplicate entries.

#### E. Printable A4 Weekly PDF Export *(Phase 4 — Pre-Analytics)*
1. From **Settings & Data** (or **Timeline**), the user picks a **start date** (anchored to its `en-NZ` Monday-start week) and a **number of weeks** and clicks **Export Weekly PDF (A4)**.
2. `web` requests `GET /api/v1/export/pdf?startDate=...&weeks=...`; `api` queries fatigue check-ins, completed activities (including `times_are_estimated` and linked start→end fatigue), and daily context entries for those weeks and generates a single print-ready **A4** (`210mm × 297mm`) `.pdf` with each Monday–Sunday week laid out on dedicated page(s).
3. The user prints the downloaded PDF on physical A4 paper to inspect patterns manually before finalizing Phase 5's automated analytics.

#### F. Pattern Discovery & Lag Correlation *(Deferred to Post-MVP Phase 5)*
1. Automated multi-day pattern discovery is intentionally deferred until Phase 5 so exact crash-detection formulas and lag-correlation definitions can be validated against real collected data and Phase 4 paper analysis. *(Single-day intra-day fatigue + activity charting is delivered earlier in **Phase 3.1** on `/timeline` using the existing `/api/v1/timeline` endpoint with zero schema or API changes.)*
2. When implemented in Phase 5, analytics endpoints will query documented PostgreSQL analytical views (filtering strictly to completed `activity_logs`) so the **Web UI** and **Google Antigravity** ad-hoc SQL queries always share the exact same definitions.
3. During MVP (Phases 1–4), Google Antigravity can already query raw tables and `v_unified_timeline` directly via `fatigue_readonly` or `/api/v1/export/json`.

---

## 4. Local Docker Architecture & Security Boundaries

### 4.1 Network & Port Exposure
- All host port mappings bind strictly to loopback (`127.0.0.1`), never `0.0.0.0`:
  - **Web UI (+ proxied API):** `127.0.0.1:8080 -> web:80`
  - **PostgreSQL (optional local client access):** either **not published** to the host (accessed via `docker compose exec postgres psql ...`) OR published strictly on `127.0.0.1:5432`. Keeping Postgres internal-only by default (accessed via `docker compose exec`) minimizes host port conflicts while remaining 100% accessible to Antigravity and local backup scripts.
- **No Authentication Layer:** Because the app runs strictly on `127.0.0.1` for personal use on the user's machine, no login screen, password hash, or session middleware is implemented (see [ADR-003](adrs/003-local-only-docker-no-auth.md)).

### 4.2 Startup & Migration Lifecycle
1. `postgres` container starts and passes `pg_isready` healthcheck.
2. On first boot (empty volume), Postgres shell init script (`01-create-readonly-role.sh`) configures the database timezone to `Pacific/Auckland`, creates the read-only role `fatigue_readonly` from environment variables, and grants `SELECT`-only privileges (including `ALTER DEFAULT PRIVILEGES FOR ROLE <app_user> IN SCHEMA public GRANT SELECT ON TABLES TO fatigue_readonly`).
3. `api` container starts (waiting on `postgres: service_healthy`), drops managed SQL views (`DROP VIEW IF EXISTS ... CASCADE`) prior to executing any pending Drizzle SQL table migrations (so PostgreSQL never blocks `ALTER TABLE` migrations on view dependencies), immediately runs the idempotent SQL views script (`apps/api/src/db/views.sql`, which recreates all views in dependency order and reapplies `fatigue_readonly` `SELECT` grants in a single transaction), and starts listening on port `3001`.
4. `web` container starts and serves the React SPA + reverse-proxies `/api/*` to `api:3001`.

### 4.3 Production & Isolated Verification / E2E Compose Modes (NFR-11, NFR-13)
The Docker setup is intentionally minimal—using just **two** Compose files built from the same production Dockerfiles, with no hot-reloading dev stack or bind-mounted containers:
- **Daily Use / Production (`docker-compose.yml`, project `fatigue-manager`):** Runs compiled production containers (`web` Nginx + built `api` + `postgres` backed by persistent `fatigue_pgdata`) for fast, low-memory background execution on `127.0.0.1:8080`. This is the **sole** stack that mounts `fatigue_pgdata`. Nginx serves `index.html` with `Cache-Control: no-store, no-cache, must-revalidate` (while hashed `/assets/*` files remain cacheable) so updating the daily-use app after verified changes is simply `docker compose up --build -d` followed by pressing `F5` in Chrome.
- **Isolated Verification, Preview & E2E Stack (`docker-compose.test.yml`, project `fatigue-e2e`):** Spins up an isolated, ephemeral stack using the **same built production images** (`web` mapped to `127.0.0.1:8081:80` + `api` + `tmpfs` PostgreSQL `fatigue_manager_test`) alongside a dedicated Playwright Docker container (`mcr.microsoft.com/playwright`, Chromium `1920×1080`, `Pacific/Auckland`, `en-NZ`). Never shares networks, ports, or volumes with `fatigue_pgdata` or `127.0.0.1:8080`. Used for DB-backed API integration tests (`pnpm test:integration`, connecting to the ephemeral `postgres` container via loopback `127.0.0.1:5433`), automated Playwright E2E runs (`pnpm test:e2e`), and optional manual browser previews of WIP changes (`docker compose -p fatigue-e2e -f docker-compose.test.yml up --build web`, opening `http://127.0.0.1:8081`) without risking live personal data (see [Testing & E2E](testing-and-e2e.md) and [ADR-005](adrs/005-containerized-playwright-e2e-testing.md)).

### 4.4 New Zealand Timezone & Locale Runtime Configuration (NFR-12)
- **Single Fixed Timezone (`Pacific/Auckland`):** All Docker services (`postgres`, `api`, `web`, `playwright`) run with `TZ=Pacific/Auckland` so New Zealand daylight saving transitions (NZST `UTC+12` ↔ NZDT `UTC+13`) are handled automatically via IANA timezone rules rather than fixed UTC offsets.
- **Alpine `tzdata` Requirement:** Alpine-based images (`node:22-alpine` for `api`, `nginx:alpine` for `web`) MUST install the `tzdata` package so `TZ=Pacific/Auckland` resolves accurate NZST/NZDT rules instead of falling back to UTC.
- **PostgreSQL Timezone:** The `postgres` container sets `TZ=Pacific/Auckland` and `PGTZ=Pacific/Auckland`, AND explicitly configures the database default via `ALTER DATABASE <db> SET timezone TO 'Pacific/Auckland'` (and/or `-c timezone=Pacific/Auckland`) so every client session—including `node-postgres` from `apps/api`, which ignores `PGTZ`—evaluates `CURRENT_DATE` and `AT TIME ZONE 'Pacific/Auckland'` in New Zealand local time year-round.
- **New Zealand Locale (`en-NZ`):** The frontend sets `<html lang="en-NZ">` and formats all dates, times, and numbers using `en-NZ` + `Pacific/Auckland` via shared helpers in `packages/shared` (never `en-US` and never raw UTC date slicing).

---

## 5. Data Durability, Backup & Restore Strategy

Because Fatigue Manager stores personal health and energy history inside Docker, protecting against accidental `docker compose down -v` or machine migrations is critical.

### Three Layers of Data Safety
1. **Persistent Named Volume (`fatigue_pgdata`):** Normal container rebuilds (`docker compose up --build`) and restarts preserve all PostgreSQL 18 data automatically (mounted at `/var/lib/postgresql` per PostgreSQL 18's versioned `PGDATA` layout). Only `docker-compose.yml` (`fatigue-manager`) mounts `fatigue_pgdata`; all development verification, previews, and E2E testing run strictly against the isolated ephemeral `tmpfs` database (`/var/lib/postgresql`) in `docker-compose.test.yml` (NFR-11, NFR-13).
2. **Database-Level Backups (`pg_dump` / `pg_restore`) — Authoritative Restore Path:**
   - A documented helper script (`scripts/backup-db.ps1`) runs `pg_dump -Fc -f /tmp/<file>.dump` **inside** the `postgres` container, copies the binary dump out via `docker compose cp` into a git-ignored local `./backups/` folder with an NZ (`Pacific/Auckland`) timestamp, and deletes the temporary container file. *(Never redirect binary `pg_dump` stdout with PowerShell `>` / `Out-File`, as Windows PowerShell 5.1 re-encodes redirected stdout as UTF-16 text and silently corrupts binary `.dump` files.)*
   - A companion `scripts/restore-db.ps1` stops `api` first (`docker compose stop api`, preventing active connection pools from locking or conflicting with schema replacement), copies the selected `.dump` file into the `postgres` container via `docker compose cp`, runs `pg_restore --clean --if-exists --no-owner`, deletes the temporary container file, re-verifies `fatigue_readonly` `SELECT` grants and row counts, and starts `api` again (`docker compose start api`) so migrations/`views.sql` and DB pools re-initialize cleanly.
   - **Dedicated Backup & Restore Guide (`docs/database-backup.md`):** Once core daily logging is implemented in Phase 1 (when real personal data begins accumulating), the operational database backup and restore process MUST be documented in a dedicated `docs/database-backup.md` file (and linked from `README.md`), covering script usage, backup file locations/retention, off-machine backup copies, verification, and restore steps—then kept in sync and re-verified during Phase 3's full round-trip test.
3. **Application-Level Exports (One-Way JSON, CSV & Printable A4 PDF):**
   - The UI provides one-click **Export JSON** (complete structured snapshot of all tables + settings), **Export CSV** (human-readable tabular files), and *(Phase 4)* **Export Weekly PDF (A4)** (backend-generated multi-week print report on A4 paper) via `/api/v1/export`.
   - These exports are **strictly one-way** for portability, physical paper review, and ad-hoc AI analysis; in-app JSON import is explicitly out of scope, and `pg_dump` / `pg_restore` remains the sole supported backup and restore mechanism.

---

## 6. Designing for an Antigravity-Maintained Codebase

Since Google Antigravity will author and maintain 100% of the code, the architecture intentionally incorporates guardrails that make AI-driven development reliable across many future sessions:

1. **Repository Context Anchor (`AGENTS.md`):** Maintained at repo root (established in Phase 0) to point future sessions directly to this `docs/` suite, commands, and coding conventions.
2. **Single Source of Truth Contracts:** Shared Zod schemas in `packages/shared` guarantee that API routes, database inserts, OpenAPI docs, and React forms stay synchronized at compile time and runtime.
3. **Deterministic Verification Commands:** Standardized scripts (`typecheck`, `lint`, `test:unit`, `test:integration`, `build`, and containerized `test:e2e`) allow Antigravity to verify changes cleanly across DB-free unit tests, ephemeral-DB API integration tests, and full-stack browser tests (targeted E2E specs during work; full E2E suite before finishing any feature/phase or when requested).
4. **Database Schema as Code + Versioned Migrations:** Drizzle schema files + SQL migration files ensure schema changes are repeatable, inspectable, and never rely on manual database tweaks.
5. **Documented ADRs:** Architectural decisions live in `docs/adrs/` so future sessions do not accidentally reverse intentional design choices (e.g., accidentally adding auth or breaking loopback-only binding).
