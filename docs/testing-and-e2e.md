# Fatigue Manager — Testing Strategy & Playwright E2E Suite

> **Status:** Architecture Baseline (Phases 0–3.1 Implemented & Verified; **Phase 4** Printable A4 Weekly PDF Export Next)  
> **Implementation Progress:** Phases 0–3.1 Complete — isolated `fatigue-e2e` Docker stack, containerized Playwright runner, runtime hygiene fixture, and specs `01`–`08` (20/20 tests, including Phase 3.1's graphical single-day Timeline Chart view in `07-timeline.spec.ts`) are implemented and passing ([Phase 3.1 Completion Report](completion-reports/phase-3.1-completion-report.md)).  
> **Primary Consumer:** Google Antigravity (automated verification during and after implementation)

---

## 1. Purpose & Testing Pyramid

Because 100% of Fatigue Manager is authored and maintained by Google Antigravity, automated verification must prove not only that individual functions work, but that the **real built Docker stack** (Nginx SPA + Fastify API + PostgreSQL + SQL analytical views) works end-to-end in a real browser.

| Layer | Tools | Runs Where | Scope & Responsibility |
|---|---|---|---|
| **Unit & Schema Tests (No DB)** | Vitest | Host / workspace (`pnpm test:unit`) | Zero-DB fast tests: shared Zod schemas (`packages/shared`), `Pacific/Auckland` DST transition & midnight-boundary date/time helpers (NZST `UTC+12` ↔ NZDT `UTC+13`), `en-NZ` formatting helpers, pure domain/serialization logic, and pure UI component tests. |
| **API & DB Integration Tests** | Vitest + Fastify `.inject()` | Workspace against isolated ephemeral Docker PostgreSQL (`pnpm test:integration`) | Database-backed route & service tests against `fatigue_manager_test` (`tmpfs`, `127.0.0.1:5433`, via `scripts/run-integration.ps1`): route validation, error envelopes, PostgreSQL constraints & triggers, transactional event conversion, Drizzle migrations + `views.sql` calculations, `fatigue_readonly` grants, and CSV/JSON export queries. |
| **End-to-End (E2E) Browser Tests** | **Playwright** (Chromium desktop `1920×1080`) | **Dedicated Playwright Docker container** against an **isolated ephemeral Docker Compose test stack** (`pnpm test:e2e`) | Full-stack user journeys, persistence across page reloads, real Nginx reverse-proxy behavior, strict runtime hygiene, and end-to-end UI analytics verification. |

---

## 2. Isolated Ephemeral Test Environment

Protecting the user's real personal fatigue history in the persistent `fatigue_pgdata` Docker volume is a hard invariant. Playwright E2E tests **never** connect to the live application container (`127.0.0.1:8080`) or the production PostgreSQL volume.

### 2.1 Container Topology (`docker-compose.test.yml`)

E2E tests run under a dedicated Docker Compose project name (`fatigue-e2e`) with an ephemeral, memory-backed PostgreSQL database (`tmpfs`) and an isolated Docker network (`fatigue-e2e-net`):

```mermaid
flowchart TB
    AGY["Google Antigravity / User\n(runs scripts/run-e2e.ps1 or pnpm test:e2e)"]

    subgraph ProdStack["Live Personal Stack (Project: fatigue-manager) — UNTOUCHED"]
        ProdWeb["web (127.0.0.1:8080)"]
        ProdDb[("postgres + fatigue_pgdata\n(Personal Data)")]
        ProdWeb --- ProdDb
    end

    subgraph TestStack["Isolated E2E Stack (Project: fatigue-e2e) — EPHEMERAL"]
        subgraph E2ENet["Docker Network: fatigue-e2e-net"]
            PW["playwright container\nmcr.microsoft.com/playwright\nChromium 1920x1080"]
            TestWeb["web container\nBuilt Nginx + Vite SPA\n(internal :80, host 127.0.0.1:8081)"]
            TestApi["api container\nBuilt Fastify + Drizzle\n(internal :3001)"]
            TestDb[("postgres container\nPostgreSQL 18 (tmpfs)\nDB: fatigue_manager_test")]
        end
    end

    Artifacts["Host Directory (git-ignored):\n./tests/e2e/test-results/\n./tests/e2e/playwright-report/"]

    AGY -->|"docker compose -p fatigue-e2e ..."| PW
    PW -->|"HTTP (http://fatigue-web)"| TestWeb
    TestWeb -->|"Reverse Proxy (/api/*)"| TestApi
    TestApi -->|"SQL (fatigue_app)"| TestDb
    PW -.->|"Reset & Seed Fixtures\n(fatigue_manager_test only)"| TestDb
    PW -->|"Writes traces, screenshots,\nJSON & HTML reports"| Artifacts
```

### 2.2 Isolation & Safety Guarantees

1. **Separate Compose Project (`-p fatigue-e2e`):** Ensures zero container, network, or volume name collisions with the user's running `fatigue-manager` stack. Tests can run safely even while the user has the live app open at `http://127.0.0.1:8080`.
2. **Ephemeral PostgreSQL (`tmpfs`):** The test database uses `tmpfs` (or an anonymous ephemeral volume torn down via `docker compose -p fatigue-e2e down -v`) and **never mounts `fatigue_pgdata`**.
3. **Dedicated Test Database Name (`fatigue_manager_test`) & Loopback Integration Port (`127.0.0.1:5433`):** Test reset/seed helpers (shared by both integration and E2E suites) enforce a runtime assertion that `DATABASE_URL` targets a database name ending in `_test` (refusing to execute otherwise). The ephemeral `postgres` service in `docker-compose.test.yml` binds strictly to `127.0.0.1:5433:5432` so host-side `pnpm test:integration` (Fastify `.inject()`) can connect to `fatigue_manager_test` without touching `fatigue_pgdata` or colliding with default PostgreSQL port `5432`.
4. **No Destructive Production API Endpoints:** Because the Playwright container runs inside `fatigue-e2e-net`, test fixtures reset and seed the ephemeral test database directly via PostgreSQL (or create data through standard `/api/v1/*` endpoints) without adding any test-only wipe/reset endpoints to `apps/api`.
5. **Dedicated Host Debug / Preview Port (`127.0.0.1:8081`):** Inside the test network, Playwright targets `http://fatigue-web` (a Docker network alias on the `web` service, avoiding Chromium's automatic HTTPS upgrade on bare `http://web`). The test `web` service always maps `127.0.0.1:8081:80` so manual browser inspection or WIP previews are always available without conflicting with `127.0.0.1:8080` or touching `fatigue_pgdata`.
6. **Production-Parity Containers:** The E2E stack runs the **built production Dockerfiles** for `web` (Nginx + Vite bundle, with an explicit Docker `healthcheck` probing `http://127.0.0.1/`) and `api` (compiled Fastify + startup Drizzle migrations + `views.sql` + `01-create-readonly-role.sh`), validating Nginx SPA routing, `/api/*` proxying, and database migrations on every run.

---

## 3. Containerized Playwright Runner Specification

Playwright executes entirely inside a dedicated Docker container (`tests/e2e/Dockerfile`) so **no local browser binaries need to be installed on the Windows host**.

| Aspect | Specification | Rationale |
|---|---|---|
| **Base Image** | `mcr.microsoft.com/playwright:v<exact-version>-noble` | Pre-bundles Chromium and all OS dependencies; **version tag MUST match** `@playwright/test` in `tests/e2e/package.json` to prevent browser-binary mismatch errors. |
| **Browser & Viewport** | Chromium desktop only, fixed `1920×1080` viewport, headless | Matches NFR-4 (desktop Google Chrome only) and keeps Antigravity verification fast and deterministic. |
| **Shared Memory** | `ipc: host` or `shm_size: "1gb"` on the `playwright` service | Prevents Chromium tab crashes caused by Docker's default 64 MB `/dev/shm` limit. |
| **Parallelism** | `workers: 1`, `fullyParallel: false` | Single-user app with singleton `user_settings` and shared test DB; sequential execution eliminates cross-test database races while staying fast. |
| **Retries** | `retries: 0` locally (or max `1` only if explicitly enabled) | Surfacing flakes immediately prevents masking race conditions in an AI-maintained codebase. |
| **Base URL** | `http://fatigue-web` (injected via `E2E_BASE_URL`) | Talks directly to Nginx over `fatigue-e2e-net` via the `fatigue-web` network alias on `web` (avoiding Chromium HSTS auto-upgrade on bare `http://web`), verifying SPA fallback and `/api/*` proxy rules. |
| **Timezone & Locale** | Fixed `TZ=Pacific/Auckland` on all test containers + Playwright context `timezoneId: 'Pacific/Auckland'` and `locale: 'en-NZ'` | Matches NFR-12 (New Zealand timezone with automatic NZST/NZDT daylight saving rules and `en-NZ` locale — never `en-US`); keeps calendar-date bucketing, day-first date rendering, and time-of-day assertions deterministic regardless of container UTC defaults. |
| **Reporters & Failure Artifacts** | `list` + `json` (`test-results/results.json`) + `html` (`playwright-report/`); `trace: "retain-on-failure"`, `screenshot: "only-on-failure"`, `video: "retain-on-failure"` | Mounted back to the host via bind volumes so Antigravity can read structured JSON results and inspect failure screenshots/traces directly. |

---

## 4. Test Data Management & Strict Runtime Hygiene

### 4.1 Per-Test Database Reset & Seeding

1. **Clean Slate Before Every Test:** A shared Playwright fixture (`test` extended from `@playwright/test`) truncates mutable tables (`fatigue_entries`, `activity_logs`, `daily_context_entries`, `upcoming_events`, `activity_templates`, `daily_factor_templates`) and restores the singleton `user_settings` row (`id = 1`) to known defaults before each test.
2. **Two Complementary Seeding Modes:**
   - **UI / API Flow Seeding:** Standard CRUD and journey tests create records via the UI (or via Playwright's `request` API fixture for prerequisite setup like templates/past events) to test real user workflows end-to-end.
   - **Deterministic Multi-Day Analytics Seeding *(Phase 5 — Post-MVP)*:** Once analytical rules are finalized in Phase 5, pattern-discovery tests (`10-patterns-analytics.spec.ts`) will seed a controlled multi-day dataset directly into the ephemeral test PostgreSQL database so every finalized chart, daily-context annotation, confounder filter, and lag matrix value can be asserted with exact expected numbers.

### 4.2 Strict Runtime Hygiene Fixture (Enabled by Default)

Every Playwright test automatically attaches listeners to the `page` instance via the shared test fixture and **fails the test** if any of the following occur:
1. **Uncaught JavaScript Exception:** Any `pageerror` event in the browser.
2. **Console Errors:** Any `console.error(...)` message emitted by the application or React/Recharts runtime.
3. **Unexpected Failed Network Requests:** Any `requestfailed` event or any `/api/*` HTTP response with status `>= 400`. *(Browser navigation-aborted requests — `net::ERR_ABORTED` on intentional page navigations — are excluded so fast Playwright transitions do not cause false positives.)*

*Opt-out for negative tests:* Tests intentionally exercising error handling (e.g., submitting invalid input to verify validation feedback or checking duplicate-conversion `409 Conflict` handling) explicitly annotate allowed status codes/messages via a fixture helper (e.g., `runtimeHygiene.allowStatus(400)` or `allowStatus(409)`) so strict enforcement stays active for everything else.

---

## 5. Authoring Conventions for Antigravity

To keep E2E tests resilient across iterative AI-authored UI changes:

1. **Semantic Locators First:** Prefer Playwright user-facing locators (`getByRole`, `getByLabel`, `getByPlaceholder`, `getByText`) so tests also validate real interactive labels and controls.
2. **Targeted `data-testid` for Data Visualizations & Complex Grids:** Timeline single-day graphical chart elements (Phase 3.1), Recharts SVG charts (Phase 5), timeline day columns, and Day `0..+3` lag matrix cells should expose stable, documented `data-testid` attributes (e.g., `data-testid="timeline-view-chart"`, `data-testid="timeline-day-chart"`, `data-testid="timeline-chart-fatigue-point-<id>"`, `data-testid="timeline-chart-activity-bar-<id>"`, `data-testid="timeline-chart-untimed-strip"`, `data-testid="lag-matrix-row"`, `data-testid="crash-day-marker"`, `data-testid="fatigue-level-7"`) so assertions never depend on brittle CSS class names or internal SVG paths.
3. **Web-First Assertions Only:** Always use auto-retrying Playwright assertions (`await expect(locator).toBeVisible()`, `toHaveText()`, `toHaveCount()`) and response waits (`page.waitForResponse(...)`). **Never** use arbitrary sleeps (`page.waitForTimeout(...)`).
4. **Persistence Proof:** Core write journeys (create, edit, convert, settings update) MUST reload the page (`await page.reload()`) and re-assert that the persisted state renders accurately from PostgreSQL—not merely from optimistic client cache.
5. **Deterministic Dates:** Anchor multi-day E2E fixture datasets relative to the **real current `Pacific/Auckland` calendar date** (e.g., `today - 20d` through `today`, computed inside the fixture seeder using `Pacific/Auckland`) rather than freezing only the browser clock with `page.clock` (which would desync Chromium from the real server/PostgreSQL `CURRENT_DATE`). Reserve fixed-clock testing of NZST/NZDT DST transitions (`UTC+12` ↔ `UTC+13`) and midnight boundaries for Vitest unit and Fastify `.inject()` integration tests where clocks are cleanly injectable. Assert UI dates using `en-NZ` day-first formats (never `en-US`).

---

## 6. E2E Test Suite Specification (Mapped to Requirements & Phases)

Each implementation phase adds its corresponding Playwright specs to `tests/e2e/specs/`:

| Spec File | Phase | Requirements Covered | Core Assertions |
|---|---|---|---|
| `01-smoke-and-shell.spec.ts` | **Phase 0 (✅ Implemented)** | NFR-2, NFR-3, NFR-5, NFR-8, NFR-11, NFR-12, NFR-13, FR-7 | App loads at `/` (the logging-only **Log** screen) with no login gate, showing only quick logging controls (including the collapsed-by-default Daily Context toggle; no log feeds, upcoming events, or banners); `<html lang="en-NZ">` is set and visible dates render in `en-NZ` day-first format (never `en-US` month-first); sidebar navigation works across all MVP routes (`/`, `/today`, `/timeline`, `/data-check` once added in Phase 1.6, `/library`, `/settings`, plus `/patterns` once added in Phase 5); SPA deep-link reload (e.g., `/today`, `/timeline`) succeeds via Nginx fallback; `/` (`index.html`) returns `Cache-Control: no-store` so `F5` after a rebuild fetches fresh assets; `/api/v1/health` returns `{ status: "ok", db: "connected" }`; `/api/v1/openapi.json` returns valid OpenAPI JSON; strict runtime hygiene passes. |
| `02-fatigue-checkins.spec.ts` | **Phase 1 / 1.5 (MVP)** | FR-1, FR-7, NFR-8, NFR-12 | 2-click fatigue check-in on `/` (pick level `1–10` → Save) without typing; 1-click **Undo** on the save confirmation toast removes an accidental check-in; retroactive check-in via collapsed date/time controls (verifying `entry_date` is the source of truth while `recorded_at` audit timestamp validly disagrees without displaying a wrong-day clock time); optional `occurredAt` editing and clearing; verifies neither time-of-day nor Crash/PEM inputs appear; verify check-ins appear on `/today` (Today's log feed) with edit and delete; verify deleting a check-in linked as an activity's mandatory ending check-in is blocked gracefully (`409 Conflict` naming the activity), while deleting a check-in linked only as an optional starting check-in succeeds and unlinks cleanly; persistence verified across full page reload. |
| `03-activities-and-library.spec.ts` | **Phase 1 / 1.5 / 1.6 (MVP)** | FR-2, FR-3, FR-4.1, FR-7 | Create `draining`, `restorative`, and `neutral` expected-outcome templates in Activity Library (no `1–5` impact field; optional `category` and `defaultDurationMinutes`); duplicate active `(name, kind)` rejected gracefully (`409 Conflict`, including whitespace variants), while same name across different expected outcomes is allowed; restoring an archived template whose `(name, kind)` collides with an active one returns `409 Conflict`; instant/retroactive quick-log from `/` using template or ad-hoc entry with optional starting fatigue check-in (omitted, created inline `1–10`, or attached to an existing check-in) and mandatory ending fatigue check-in (created inline `1–10` or attached to an existing check-in), verifying **no manual duration input**, automatic duration calculation from same-day start/end times, `"Times are an estimate"` toggle & display, and 1-click **Undo** removing brand-new check-in(s) while preserving any attached pre-existing check-in; verify back-to-back activity sharing (Activity 1's ending check-in attached as Activity 2's starting check-in) and same-activity duplicate start/end rejection; **Start & Finish Later flow:** start an activity on `/` with optional starting fatigue check-in → verify calm `"Started HH:mm"` display (no ticking clock) and persistence across reload → attempting to start a second activity prompts to finish or discard the active one (`409 Conflict`) → finish with editable same-day `startedAt`/`endedAt`, auto-calculated duration (no manual duration input), optional `"Times are an estimate"` toggle, optional start check-in update, and mandatory ending check-in (`1–10` or existing) → appears on `/today` with start→end fatigue summary + `est.` indicator AND check-ins in chronological feed with linked-activity tags, persisting across reload; verify discarding an in-progress activity removes the activity cleanly while preserving its starting fatigue check-in as a standalone check-in; verify normal delete of a completed activity on `/today` keeps linked check-ins intact; verify retired `/migration` route redirects cleanly to `/` with no migration UI; edit/archive and restore template while confirming historical log snapshots remain intact after reload. |
| `04-daily-context.spec.ts` | **Phase 1 (MVP)** | FR-7, FR-8, NFR-8, NFR-12 | Daily Context quick-add is collapsed by default on `/`; create reusable factor templates (e.g., `Illness`, `High stress`) in the **Daily Factors** tab on `/library` and verify duplicate active names (and colliding restores) are rejected gracefully (`409 Conflict`); expand quick-add on `/` to log multiple single-day entries (reusable factor + one-off label with optional `"Also save as reusable factor"` and notes, no rating required), verifying 1-click **Undo** toast and retroactive dating; verify day-level pills appear on `/today` with edit/delete and persist across reload; verify **"Copy from yesterday"** shortcut copies yesterday's factors to today idempotently without duplicating already-present factors (across both templated and ad-hoc entries); archive and restore a factor template while confirming historical daily context entries remain intact. |
| `05-data-check.spec.ts` | **Phase 1.6 (MVP)** | FR-3, FR-7, FR-9 | Navigate to top-level **Data Check** (`/data-check`) from sidebar (verifying `/` displays no chronological warning banners); seed/create retroactive activities with out-of-order linked start/end fatigue check-ins (and overlapping activities / date-time mismatches) → verify `/data-check` highlights each anomaly cleanly with `est.` context where applicable; click inline **Edit** directly from `/data-check` to correct timestamps or linked check-ins → verify anomaly clears immediately and persists across page reload, transitioning to calm all-clear state. |
| `06-events-and-conversion.spec.ts` | **Phase 2 (MVP)** | FR-4, FR-7 | Create strictly single-day upcoming events (`event_date` only, expected outcome `kind` draining/restorative/neutral, optional `startTime`, optional template link — no `1–5` `expectedImpact`); verify appearance in `/today` "Coming Up" (and explicitly **not** on `/`); verify an event scheduled for **today** does NOT prematurely show a "passed" conversion banner; seed/create strictly past pending events (`event_date < today`, with and without `startTime`) → verify gentle conversion prompt appears on `/today` (and not on `/`); convert event with confirmed expected outcome `kind`, optional starting fatigue check-in, mandatory ending fatigue check-in (new `1–10` or existing), and optional same-day start/end times (auto-calculated duration, no manual duration input, optional `"Times are an estimate"` toggle) → verify atomic completed activity log & check-in creation (carrying `startTime` into `startedAt`), prompt dismissal, persistence across reload, and duplicate/non-upcoming conversion rejection (`409 Conflict`); verify `completed_without_log` and `cancelled` flows. |
| `07-timeline.spec.ts` | **Phase 3 & 3.1 (✅ Implemented)** | FR-5.1, FR-5.2, FR-8 | **List mode (Phase 3):** Unified Day and 7-Day Week timeline views render day-level Daily Context pills/notes at the top of each day alongside fatigue check-ins (anchored to `entry_date`, without displaying a wrong-day clock time on retroactive entries, and showing subtle linked-activity tags), completed activities (showing expected outcome `kind`, start→end fatigue summary, and `est.` badge when `timesAreEstimated = true`), and **active upcoming** single-day events (`status = 'upcoming'`) chronologically in one view; converted, cancelled, and dismissed events are excluded so converted events never appear twice; inline add/edit/delete of daily context works on `/timeline`; date navigation works cleanly; in-progress activities are excluded until finished; unlogged days render neutrally without guilt cues or false zero values. **Single-day Chart mode (Phase 3.1):** Verify the persistent `List \| Chart` toggle defaults to `List`; switching to `Chart` hides the `Day \| 7-Day Week` selector and displays the single-day `00:00–24:00` graphical view with `1–10` Y-axis, subtle `1–3` / `4–6` / `7–10` zone bands, day-level Daily Context badges, timed fatigue check-in points connected by a line, shared-X-axis completed-activity swimlane bars (colored by expected outcome, dashed for `timesAreEstimated = true`, marker for start-only activities, stacked when overlapping) + subtle vertical shading, rich hover tooltips on points and activities, and a subtle **"Untimed entries"** strip keeping untimed check-ins/activities off the clock X-axis; verify single-day `Prev` / `Today` / `Next` navigation, neutral empty-day rendering, and switching back to `List` restoring the `Day \| 7-Day Week` selector cleanly. |
| `08-settings-and-export.spec.ts` | **Phase 3 (MVP — ✅ Implemented)** | FR-6, FR-8, NFR-7, NFR-8, NFR-12 | Toggle light/dark theme and verify persistence across reload; verify read-only `Pacific/Auckland` / `en-NZ` timezone & locale indicator and clear note that JSON/CSV exports are one-way (PostgreSQL backup/restore is authoritative); trigger UI **Export JSON** (verifying `dailyFactorTemplates`, `dailyContextEntries`, and `timesAreEstimated` are included) and **Export CSV** (including `daily_context_entries` and `times_are_estimated`) downloads via Playwright download events and validate non-empty, well-formed JSON/CSV content matching seeded records. |
| `09-pdf-export.spec.ts` | **Phase 4 (Print Export)** | FR-6.1, NFR-12 | Select a start date and number of weeks in the Printable A4 Weekly PDF export control, trigger download via Playwright download event, and verify a non-empty valid `.pdf` file (`%PDF-` header, `application/pdf`) is returned cleanly across multi-week seeded data under strict runtime hygiene. |
| `10-patterns-analytics.spec.ts` | **Phase 5 (Post-MVP — Deferred)** | FR-5.3, FR-6.2, FR-3, FR-8 | *Finalized before Phase 5 once analytical formulas are locked in against real data and Phase 4 A4 printouts:* verify empty/sparse states (never plotting unlogged days as `0`, excluding `in_progress` activities), finalized trend charts / range switches with day-level context factor annotations, crash detection & configurable thresholds in Settings, time-of-day averages, and finalized lag analysis metrics, confounder filtering (e.g., excluding `Illness` days), and small-sample guardrails against a deterministic multi-day seeded dataset. |

*(Post-Implementation Quality Phases: After Phase 5 completes, **Phase 6 — Full Test Audit** performs a holistic coverage audit across unit, integration, and E2E suites, followed by **Phase 7 — Comprehensive Code Review**; exact criteria for both phases will be decided when they begin.)*

---

## 7. Antigravity Execution Workflow & Verification Cadence

### 7.1 Tiered Verification Cadence

Antigravity follows a **tiered E2E verification cadence** (documented in root `AGENTS.md`):

1. **During Feature Implementation (Targeted Runs):**
   - After modifying a specific screen, route, or migration, run the targeted Playwright spec(s) covering the affected area (e.g., `06-events-and-conversion.spec.ts`) for fast feedback (supporting `-NoBuild` when only spec files changed).
2. **Before Completing Any Feature or Implementation Phase (Full Suite Gate):**
   - Run the **entire Playwright E2E suite** (`01` through the current phase's specs) against freshly rebuilt test containers (`--build`) before declaring the feature or phase complete.
3. **On Explicit User Request:**
   - Run the **entire Playwright E2E suite** whenever the user asks to validate the application end-to-end.

### 7.2 Standard Commands

Two helper scripts (`scripts/run-integration.ps1` and `scripts/run-e2e.ps1`) and root `package.json` scripts keep unit (no-DB), integration (DB), and E2E testing clearly separated:

- **Unit & schema tests (no database, instant host-side feedback):**
  ```powershell
  pnpm test:unit
  ```
- **API & DB integration tests (ephemeral `tmpfs` PostgreSQL 18 `fatigue_manager_test` on `127.0.0.1:5433`, torn down cleanly after run):**
  ```powershell
  pnpm test:integration
  # Underlying flow (scripts/run-integration.ps1):
  # 1. docker compose -p fatigue-e2e -f docker-compose.test.yml up -d --wait postgres
  # 2. Run Drizzle migrations + views.sql + Vitest Fastify .inject() integration tests against 127.0.0.1:5433/fatigue_manager_test
  # 3. docker compose -p fatigue-e2e -f docker-compose.test.yml down -v (in finally block)
  ```
- **Full E2E suite (rebuild test containers, run all specs, tear down ephemeral stack):**
  ```powershell
  pnpm test:e2e
  # Underlying flow (scripts/run-e2e.ps1):
  # 1. docker compose -p fatigue-e2e -f docker-compose.test.yml up -d --wait --build web
  # 2. docker compose -p fatigue-e2e -f docker-compose.test.yml build playwright
  # 3. docker compose -p fatigue-e2e -f docker-compose.test.yml run --rm playwright npx playwright test
  # 4. docker compose -p fatigue-e2e -f docker-compose.test.yml down -v (in finally block)
  ```
- **Targeted E2E run (single spec or fast `-NoBuild` iteration during active development):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-e2e.ps1 -Spec "01-smoke-and-shell.spec.ts" -NoBuild
  ```

### 7.3 Failure Diagnostics for Antigravity

When a Playwright test fails:
1. Antigravity reads the structured summary in `tests/e2e/test-results/results.json` and container stdout logs.
2. Antigravity inspects captured failure screenshots (`tests/e2e/test-results/**/test-failed-*.png`) and Playwright traces (`trace.zip`) written to the mounted host directory.
3. If the failure points to a backend or database issue, Antigravity captures `api` / `postgres` container logs from `fatigue-e2e` before tearing down the stack.
4. Antigravity fixes the root cause (app bug or stale locator), re-runs the failing spec, and then runs the full suite before finishing.

---

## 8. Explicit E2E Scope Boundaries (v1)

To keep the suite fast, deterministic, and low-maintenance for an AI-maintained personal app, the following are intentionally **out of scope for v1** (and can be layered on later without architectural changes):
- **Cross-browser matrix (Firefox / WebKit):** Out of scope per NFR-4 — desktop Google Chrome (verified via Chromium `1920×1080`) is the only browser requiring testing or consideration.
- **Pixel-level visual regression snapshots (`toHaveScreenshot()`):** Omitted in v1 to avoid brittle font/rendering diffs across Chromium upgrades.
- **Automated accessibility audit runner (`@axe-core/playwright`):** Omitted in v1; basic keyboard/label hygiene is still encouraged via semantic Playwright locators (`getByRole`, `getByLabel`).
