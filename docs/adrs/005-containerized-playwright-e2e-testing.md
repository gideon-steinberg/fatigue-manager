# ADR-005: Containerized Playwright E2E Suite Against an Isolated Ephemeral Test Stack

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Fatigue Manager is 100% authored and maintained by Google Antigravity and runs locally in Docker (`web` Nginx + `api` Fastify + `postgres`). Unit and Fastify `.inject()` integration tests verify isolated logic quickly, but they do not verify:
- Real browser interactions, React/TanStack Query state invalidation, and persistence across page reloads
- Nginx SPA routing fallback and `/api/*` reverse-proxy behavior inside the built production containers
- End-to-end rendering of unified timelines (MVP) and—once finalized in Phase 4—analytical SQL views in the UI

At the same time, the application stores the user's real personal health logs in the `fatigue_pgdata` Docker volume, so automated browser tests MUST NOT risk mutating or wiping personal data—even when the live app is running on `http://127.0.0.1:8080`.

## Decision

1. **Use Playwright (Chromium Desktop `1920×1080`, `Pacific/Auckland`, `en-NZ`)** as the automated end-to-end test framework (matching NFR-4 and NFR-12).
2. **Run Playwright Inside a Dedicated Docker Container** (`mcr.microsoft.com/playwright` pinned to the exact `@playwright/test` version in `tests/e2e/package.json`) so no browser binaries or OS dependencies need to be installed on the Windows host.
3. **Run Against an Isolated Ephemeral Docker Compose Test Stack** (`docker-compose.test.yml` launched under project name `-p fatigue-e2e`):
   - Builds and runs the real `web` (Nginx + Vite SPA) and `api` (Fastify + Drizzle migrations) containers.
   - Uses an ephemeral/tmpfs PostgreSQL database (`fatigue_manager_test`) that never mounts `fatigue_pgdata`.
   - Runs on an isolated network (`fatigue-e2e-net`), targeting `http://fatigue-web` internally (network alias on the `web` service, avoiding Chromium's HSTS auto-upgrade on bare `http://web`) while always mapping `127.0.0.1:8081:80` on the test `web` service for optional local debug inspection, guaranteeing zero port or data collisions with the live stack on `127.0.0.1:8080`.
   - Mounts git-ignored host directories (`tests/e2e/test-results/` and `tests/e2e/playwright-report/`) so Antigravity can directly inspect failure screenshots, traces, and JSON reports.
4. **Enforce Strict Runtime Hygiene & End-to-End Analytics Verification:**
   - Default Playwright fixture fails any test on uncaught `pageerror`, `console.error`, or unexpected `>= 400` `/api/*` responses (with explicit opt-out for negative tests).
   - In Phase 4 (post-MVP), dedicated multi-day fixture seeding directly against the ephemeral `fatigue_manager_test` database will verify finalized analytical views end-to-end without adding destructive test-reset endpoints to the production API.
   - Run with `workers: 1` for deterministic single-user/singleton-settings database state.
5. **Tiered Execution Cadence:** Antigravity runs targeted E2E specs while iterating on a feature, and runs the full E2E suite before completing any feature or phase (and whenever explicitly requested by the user).

## Alternatives Considered

### 1. Running Playwright Directly on the Windows Host
- **Pros:** Slightly faster single-spec iteration once browsers are installed locally; easy interactive headed mode (`--ui`).
- **Cons:** Requires installing and maintaining Chromium binaries on the host machine and introduces host-vs-container environment drift. A containerized Playwright runner keeps the entire runtime and test toolchain self-contained inside Docker.

### 2. Running E2E Against Host Dev Servers (`vite` + `tsx watch`) & a Shared Local Postgres
- **Pros:** Fast startup without container rebuilds.
- **Cons:** Skips verifying the production Nginx proxy, SPA fallback config, Dockerfiles, and startup migrations; increases risk of accidentally pointing tests at the live database.

### 3. Cross-Browser Matrix (Firefox/WebKit) + Visual Screenshot Regression (`toHaveScreenshot()`)
- **Pros:** Broader engine coverage and pixel-diff detection.
- **Cons:** Significantly slower test runs and frequent false positives from minor font/rendering shifts across image updates—unnecessary overhead given NFR-4 (the user exclusively uses desktop Google Chrome, so no other browser requires testing or consideration).

## Consequences

- **Positive:** Zero host browser setup; 100% isolation from personal health data (`fatigue_pgdata`); validates the real built Docker containers end-to-end; strict runtime hygiene catches silent frontend/API regressions automatically; failure screenshots and traces are immediately readable by Antigravity.
- **Trade-off:** Updating `@playwright/test` requires bumping the `mcr.microsoft.com/playwright` image tag in lockstep; running inside Docker requires adequate shared memory (`ipc: host` or `shm_size: "1gb"`) and slightly longer startup than host dev-server tests when rebuilding images.
