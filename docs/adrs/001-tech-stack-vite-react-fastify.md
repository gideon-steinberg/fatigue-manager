# ADR-001: React (Vite) + Fastify + TypeScript Monorepo

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Fatigue Manager is a local, single-user desktop web application whose UI must be in JavaScript/TypeScript and whose entire codebase will be authored and maintained by Google Antigravity. We need a stack that maximizes clarity, strict type safety, testability, and OpenAPI/AI discoverability while minimizing framework "magic" and subtle runtime quirks.

## Decision

Adopt a lightweight TypeScript monorepo (`pnpm` workspaces) with three packages:
1. **`packages/shared`** — Shared Zod schemas, enums, and DTO types.
2. **`apps/api`** — **Fastify** (TypeScript) with `fastify-type-provider-zod` and `@fastify/swagger` (auto-generated OpenAPI 3.1).
3. **`apps/web`** — **React + Vite** (TypeScript), TanStack Query, React Router, Tailwind CSS, and Recharts, served behind Nginx in Docker (which also reverse-proxies `/api/*` to `apps/api`).

## Alternatives Considered

### 1. Full-Stack Next.js (App Router)
- **Pros:** Single app container, unified routing.
- **Cons:** Adds SSR/RSC hydration boundaries, implicit caching behaviors, and framework coupling that are unnecessary for a strictly local desktop dashboard with zero SEO requirements. Also less clean for standalone OpenAPI generation and direct REST testing.

### 2. Express + React (Vite)
- **Pros:** Express is ubiquitous and minimal.
- **Cons:** Express lacks built-in schema validation, native async error handling ergonomics (in older patterns), and first-class OpenAPI generation—requiring more glue code to keep runtime validation, TypeScript types, and OpenAPI specs synchronized. Fastify gives all of this out of the box with a nearly identical mental model.

### 3. Express + Server-Rendered HTML (HTMX / EJS)
- **Pros:** Minimal client JavaScript.
- **Cons:** Interactive pattern-discovery charts (7/30/90d trend curves, hover tooltips, dynamic lag matrix filtering, instant 2-click optimistic check-ins) are significantly cleaner and more maintainable in React.

## Consequences

- **Positive:** Clean frontend/backend boundary; single-origin browser experience via Nginx proxy; automatic OpenAPI 3.1 spec from Zod schemas (directly aiding Antigravity AI accessibility); fast API integration tests via `fastify.inject()` without needing network sockets.
- **Trade-off:** Two application Dockerfiles (`api` and `web`) instead of one, mitigated by simple multi-stage builds and a shared TypeScript workspace.
