# Fatigue Manager — Antigravity Agent Instructions

This repository is 100% authored and maintained by Google Antigravity. Before making architectural, schema, API, or UX changes, consult the living documentation in `docs/` and the Architecture Decision Records in `docs/adrs/`.

## Documentation Map

- `docs/usage-guide.md` — Human-friendly guide to running, updating, backing up, and troubleshooting the daily production app
- `docs/database-backup.md` — Dedicated database backup & restore process guide (`pg_dump`/`pg_restore`, verification, off-machine copies)
- `docs/requirements.md` — Finalized functional & non-functional requirements and non-goals
- `docs/architecture.md` — Container topology, TypeScript monorepo design, backup/restore strategy
- `docs/data-model.md` — PostgreSQL 18 schema, constraints, indexes, and SQL views
- `docs/api-and-ai-access.md` — `/api/v1` REST contract, exports, and 3-layer AI access
- `docs/ui-flows.md` — Low-cognitive-load UX principles, calm light-mode palette, screen inventory
- `docs/testing-and-e2e.md` — Isolated ephemeral test stack, containerized Playwright E2E harness, runtime hygiene
- `docs/project-scaffolding.md` — Target folder layout, quality gates, and phased roadmap
- `docs/completion-reports/` — Phase completion reports, verification evidence, and design deviations
- `docs/adrs/001`–`006` — Accepted architectural decisions (do not reverse without explicit user approval)

## Hard Architectural Invariants

1. **Local-Only, No Auth (ADR-003, NFR-2, NFR-3):** Bind host ports strictly to `127.0.0.1` (never `0.0.0.0`). Never add login/auth layers.
2. **Desktop Google Chrome Only (NFR-4):** Only target desktop Google Chrome (`1920×1080` Chromium in Playwright). Do not add cross-browser or mobile compatibility hacks.
3. **Fixed New Zealand Timezone & Locale (NFR-12):**
   - Always use `APP_TIMEZONE = 'Pacific/Auckland'` and `APP_LOCALE = 'en-NZ'` from `@fatigue/shared`.
   - Never use `en-US`, raw UTC date slicing (`toISOString().slice(0, 10)`), or hardcoded `+12`/`+13` offsets.
   - All Docker images run with `TZ=Pacific/Auckland` (Alpine images MUST install `tzdata`), and PostgreSQL runs with `ALTER DATABASE <db> SET timezone TO 'Pacific/Auckland'`.
4. **Strict Production DB Separation (NFR-11, NFR-13):**
   - `fatigue_pgdata` MUST ONLY be mounted by `docker-compose.yml` (`fatigue-manager`, `127.0.0.1:8080`).
   - All integration tests, WIP previews, experimental migrations, and E2E runs MUST use `docker-compose.test.yml` (`-p fatigue-e2e`, ephemeral `tmpfs` `fatigue_manager_test`, `127.0.0.1:8081`).
   - PostgreSQL 18 Docker volume/tmpfs mounts target `/var/lib/postgresql` (not legacy `/var/lib/postgresql/data`).
5. **Database Safety Rules (ADR-002):**
   - All schema changes go through versioned Drizzle SQL migrations (`apps/api/src/db/migrations/`). Never manually `ALTER TABLE` inside a running container.
   - `apps/api/src/db/migrate.ts` MUST drop managed SQL views (`DROP VIEW IF EXISTS ... CASCADE`) before executing Drizzle migrations, then immediately execute `apps/api/src/db/views.sql` to recreate views and reapply `fatigue_readonly` `SELECT` grants.
   - Keep all Drizzle `DATE` columns string-typed (`mode: 'string'`).
   - Attach the shared `set_updated_at()` `BEFORE UPDATE` trigger to every table with an `updated_at` column.
   - Backup/restore scripts (`scripts/backup-db.ps1`, `scripts/restore-db.ps1`) MUST use in-container `pg_dump`/`pg_restore` + `docker compose cp` (never PowerShell `>` stdout redirection) and stop/start `api` around restores.
6. **Strict TypeScript & Shared Contracts (ADR-001):**
   - Keep `packages/shared` free of framework dependencies (only `zod`).
   - No unapproved `any`. Validate all API inputs/outputs with shared Zod schemas.
   - Keep `/` (Log) strictly logging-only (no log feeds, upcoming events, or banners per FR-7).

## Verification Commands & Tiered E2E Cadence

Run these workspace gates before considering any task complete:

- `pnpm typecheck` — TypeScript check across `packages/shared`, `apps/api`, `apps/web`
- `pnpm lint` — ESLint + Prettier formatting check
- `pnpm test:unit` — Fast zero-DB Vitest unit & schema tests
- `pnpm test:integration` — DB-backed Vitest + Fastify `.inject()` tests against isolated `fatigue-e2e` Postgres (`127.0.0.1:5433/fatigue_manager_test`)
- `pnpm build` — Full TypeScript + Vite production build
- `pnpm test:e2e` — Containerized Playwright E2E suite against freshly rebuilt isolated `fatigue-e2e` stack

### Tiered Playwright Cadence
- **During feature work:** Run targeted spec(s), e.g. `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-e2e.ps1 -Spec "01-smoke-and-shell.spec.ts"`.
- **Before finishing any feature or phase (and on user request):** Run the full `pnpm test:e2e` suite against freshly rebuilt test containers (`--build`) with strict runtime hygiene enabled.

## Git Workflow (Windows / Antigravity)

- **Do not commit or plan commits unless explicitly asked:** Never include `git add`, `git commit`, or `git push` steps in implementation or phase plans, and never commit automatically at the end of a task, stage, or phase. Do not assume a plan or phase boundary is the right place to commit—you may not have the full picture. Leave changes uncommitted in the working tree so the user can validate them (and potentially iterate with follow-up plans) before initiating a commit, typically in a separate thread.
- **When explicitly asked to run git commands (Windows / PowerShell mechanics):**
  - **Read vs. write git commands:** Read-only git commands (`git status`, `git log`, `git diff`, `git show`) work normally in the sandbox. Mutating git commands that write to `.git/` (`git add`, `git commit`, `git restore`, `git checkout`, `git reset`, `git tag`, etc.) fail in the Windows sandbox with `fatal: Unable to create '.../.git/index.lock': Permission denied` — run mutating git commands directly with `BypassSandbox: true`.
  - **Split commands instead of chaining:** Run each mutating git command (`git add ...`, `git commit ...`) as its own standalone command rather than chaining them with `;` or PowerShell `if ($LASTEXITCODE -eq 0)` blocks. Keep follow-up read-only checks (`git status`, `git log`) in a separate sandboxed command.
  - **Multi-paragraph commit messages in PowerShell 5.1:** Pass separate single-quoted `-m '...'` arguments directly to `git commit` (single quotes in PowerShell are literal and avoid `$` expansion or escaping issues). Do not try to write temporary commit-message files to the Antigravity `scratch/` directory via `write_file` (blocked by system path boundaries) and do not use bash heredocs (`<< 'EOF'`).
