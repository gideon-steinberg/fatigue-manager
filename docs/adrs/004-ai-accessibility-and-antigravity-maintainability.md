# ADR-004: AI-Accessible Data Layer & Antigravity-First Maintainability

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Two defining non-functional requirements shape this project:
1. The entire codebase will be authored and maintained in **Google Antigravity** (the user does not write code directly).
2. The user wants the application's data to be **AI-accessible** so Google Antigravity can perform ad-hoc, one-off pattern analyses beyond what is built into standard UI charts.

## Decision

### Part A: Three-Layer AI Data Accessibility
1. **OpenAPI 3.1 + JSON/CSV Exports:** Fastify auto-generates `/api/v1/openapi.json` from Zod route schemas and exposes `/api/v1/export/json` and `/api/v1/export/csv` for structured, zero-credential inspection.
2. **Read-Only PostgreSQL Role (`fatigue_readonly`) + SQL Views:** Postgres initialization (`01-create-readonly-role.sh`) creates a strictly `SELECT`-only role with access to all tables and SQL views (`v_unified_timeline` in MVP, plus finalized analytical views in Phase 4), allowing Antigravity to run arbitrary ad-hoc SQL safely via `docker compose exec -T postgres psql -U fatigue_readonly ...` with zero risk of accidental data modification.
3. **Future Local MCP Server Extension Point:** Keep the read-only SQL views and REST API clean so a lightweight local MCP server can optionally be added later without changing the core architecture.

### Part B: Antigravity-First Maintainability Conventions
1. Maintain a concise root `AGENTS.md` (created during Phase 0 scaffolding) linking to `docs/` and specifying exact verification commands.
2. Enforce strict TypeScript, shared Zod schemas (`packages/shared`), and deterministic automated verification suites (`pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:integration`, `pnpm build`, plus containerized Playwright E2E verification via `pnpm test:e2e`; see [ADR-005](005-containerized-playwright-e2e-testing.md)).
3. Keep all architectural rationale documented in `docs/adrs/` so future sessions preserve intentional design boundaries.

## Alternatives Considered

### 1. Allowing Antigravity to Use the App's Read/Write DB Role (`fatigue_app`)
- **Pros:** One fewer Postgres role to configure.
- **Cons:** Introduces avoidable risk of an accidental `UPDATE`/`DELETE` during exploratory analysis of personal health logs. A dedicated `fatigue_readonly` role makes ad-hoc analysis completely safe by construction.

### 2. Building a Full Custom MCP Server in v1
- **Pros:** Native tool invocations inside Antigravity.
- **Cons:** Adds extra moving parts before the core app exists. Layers 1 (OpenAPI + JSON export) and 2 (`fatigue_readonly` + SQL views) deliver immediate, flexible AI analysis on day one while leaving a clean door open for MCP later.

## Consequences

- **Positive:** Safe, high-powered ad-hoc analysis in Antigravity from day one; shared crash/lag logic between UI and AI queries; high confidence that future Antigravity coding sessions stay consistent and bug-free.
- **Trade-off:** Requires keeping the `fatigue_readonly` role's default `SELECT` grants intact in migrations (verified automatically in Phase 0 and CI/tests).
