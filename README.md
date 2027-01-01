# Fatigue Manager

A personal, locally hosted desktop web application for logging daily fatigue, capacity-draining and restorative activities, day-level non-activity context (such as illness or stress), and upcoming events—designed for **pattern discovery** (identifying energy drains, recovery helpers, confounding daily factors, and immediate or delayed fatigue crashes).

> **Current Phase:** Phase 3.1 Complete — MVP + Graphical Single-Day Timeline View (**Phase 4** Printable A4 Weekly PDF Export Next)  
> Full MVP daily logging (fatigue check-ins, expected-outcome activity library & linked check-in logs, daily context, chronological data checker, single-day upcoming events & post-event conversion, unified Timeline List & single-day Graphical Chart views, persisted light/dark theme, one-way JSON/CSV exports, and Antigravity read-only SQL access) is live and verified. See [Phase 3.1 Completion Report](docs/completion-reports/phase-3.1-completion-report.md) and the roadmap in [Project Scaffolding & Roadmap](docs/project-scaffolding.md).

---

## Documentation Index

| Document | Purpose |
|---|---|
| [Daily Production Usage Guide](docs/usage-guide.md) | Human-friendly guide to starting, opening, updating, backing up, restoring, and troubleshooting the daily local application. |
| [Database Backup & Restore Guide](docs/database-backup.md) | Dedicated operational guide for `pg_dump`/`pg_restore` backups, off-machine copies, dump verification, and disaster recovery. |
| [Requirements](docs/requirements.md) | Finalized functional requirements, non-functional requirements, scale definitions, and scope boundaries. |
| [System Architecture](docs/architecture.md) | Container topology, local Docker architecture, TypeScript monorepo design, backup/restore strategy, and AI-maintained codebase conventions. |
| [Data Model](docs/data-model.md) | PostgreSQL entity-relationship diagram (ERD), table definitions, constraints, indexes, and analytical SQL views. |
| [API & AI Access](docs/api-and-ai-access.md) | REST API contract (`/api/v1`), CSV/JSON export specs, and 3-layer Google Antigravity accessibility for ad-hoc analysis. |
| [UI & User Flows](docs/ui-flows.md) | Low-cognitive-load UX principles, calm light-mode design direction, screen inventory, and key user journeys. |
| [Testing & Playwright E2E](docs/testing-and-e2e.md) | Isolated ephemeral Docker test stack, containerized Playwright runner (Chromium desktop), strict runtime hygiene, E2E test suite spec, and Antigravity verification cadence. |
| [Project Scaffolding & Roadmap](docs/project-scaffolding.md) | Target folder layout, Docker service specifications, quality gates, and phased implementation plan. |
| [Completion Reports](docs/completion-reports/phase-0-completion-report.md) | Phase-by-phase implementation completion reports, verification evidence, and documented deviations from the original design. |

### Completion Reports

| Phase | Report | Status |
|---|---|---|
| Phase 0 | [Phase 0 Completion Report](docs/completion-reports/phase-0-completion-report.md) | Complete (2026-12-31) |
| Phase 1 | [Phase 1 Completion Report](docs/completion-reports/phase-1-completion-report.md) | Complete (2026-12-31) |
| Phase 1.5 (Stage 1) | [Phase 1.5 Stage 1 Completion Report](docs/completion-reports/phase-1.5-stage-1-completion-report.md) | Complete (2026-12-31) |
| Phase 1.5 (Stage 2) | [Phase 1.5 Stage 2 Completion Report](docs/completion-reports/phase-1.5-stage-2-completion-report.md) | Complete (2026-12-31) |
| Phase 1.6 | [Phase 1.6 Completion Report](docs/completion-reports/phase-1.6-completion-report.md) | Complete (2026-12-31) |
| Phase 2 | [Phase 2 Completion Report](docs/completion-reports/phase-2-completion-report.md) | Complete (2027-01-01) |
| Phase 3 | [Phase 3 Completion Report](docs/completion-reports/phase-3-completion-report.md) | Complete (2027-01-01) |
| Phase 3.1 | [Phase 3.1 Completion Report](docs/completion-reports/phase-3.1-completion-report.md) | Complete (2027-01-01) |

### Architecture Decision Records (ADRs)

| ADR | Decision |
|---|---|
| [ADR-001](docs/adrs/001-tech-stack-vite-react-fastify.md) | React (Vite) + Fastify + TypeScript Monorepo |
| [ADR-002](docs/adrs/002-postgres-drizzle-and-sql-views.md) | PostgreSQL with Drizzle ORM and Analytical SQL Views |
| [ADR-003](docs/adrs/003-local-only-docker-no-auth.md) | Local-Only Docker Deployment (`127.0.0.1`) with No Authentication |
| [ADR-004](docs/adrs/004-ai-accessibility-and-antigravity-maintainability.md) | AI-Accessible Data Layer & Antigravity-First Maintainability |
| [ADR-005](docs/adrs/005-containerized-playwright-e2e-testing.md) | Containerized Playwright E2E Suite Against an Isolated Ephemeral Test Stack |
| [ADR-006](docs/adrs/006-activity-fatigue-checkins-over-impact-scale.md) | Linked Fatigue Check-Ins & Expected Outcome Replacing the 1–5 Activity Impact Scale |

---

## High-Level Stack Summary

- **Frontend:** React + TypeScript (Vite), desktop Google Chrome only, light-mode default (with optional dark mode), low-cognitive-load UI
- **Backend:** Fastify + TypeScript + Zod + OpenAPI 3.1
- **Database:** PostgreSQL + Drizzle ORM + dedicated read-only analytical views
- **Runtime:** Local Docker Compose (`127.0.0.1` only, no external network exposure, no auth): `docker-compose.yml` for daily use (`fatigue_pgdata` on `127.0.0.1:8080`, updated via container rebuild + `F5`) and an isolated `docker-compose.test.yml` stack (`-p fatigue-e2e`, ephemeral `tmpfs` DB on `127.0.0.1:8081`) so development verification and E2E tests never touch personal data
- **Timezone & Locale:** Fixed to New Zealand (`Pacific/Auckland`, automatically handling NZST/NZDT daylight saving transitions) and New Zealand locale (`en-NZ`, never `en-US`)
- **Testing & E2E:** Vitest + Fastify `.inject()` + containerized Playwright E2E suite (Chromium desktop `1920×1080`, `Pacific/Auckland`, `en-NZ`, against an isolated ephemeral Docker Compose test stack)
- **Authoring Model:** 100% authored and maintained via Google Antigravity
