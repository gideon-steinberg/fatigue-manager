# ADR-003: Local-Only Docker Deployment (`127.0.0.1`) with No Authentication

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Fatigue Manager is strictly a personal application running locally on the user's own machine via Docker and accessed only from the desktop browser on `localhost`. Authentication adds friction—especially during high-fatigue days—and unnecessary surface area (password storage, session cookies, token rotation) when there is only one local user.

## Decision

1. **No Application Authentication:** The web UI and REST API require no login, password, or session management.
2. **Strict Loopback Binding:** All host-published ports in `docker-compose.yml` MUST bind explicitly to `127.0.0.1` (e.g., `127.0.0.1:8080:80`), never `0.0.0.0`, preventing accidental exposure on local Wi-Fi/LAN networks.
3. **Database Internal by Default:** PostgreSQL runs on the private Docker network (`fatigue-net`) and is accessed for administration, backups, or read-only AI queries via `docker compose exec postgres ...` (with an optional loopback-only port profile if a desktop SQL GUI is ever desired).
4. **Durable Named Volume + External Backups:** Data persists in a named volume (`fatigue_pgdata`), paired with documented `pg_dump` / `pg_restore` scripts and UI JSON/CSV exports.

## Alternatives Considered

### 1. Local PIN / Password Auth
- **Pros:** Protects against someone else sitting at the unlocked desktop opening `localhost:8080`.
- **Cons:** Relies on OS-level machine lock anyway; adds friction on high-fatigue days and extra auth code to maintain.

### 2. Binding to `0.0.0.0` for Phone Access on LAN
- **Pros:** Allows opening the app from a phone over home Wi-Fi.
- **Cons:** User explicitly confirmed desktop-only local access; exposing an unauthenticated health tracker on a local network violates least-exposure hygiene.

## Consequences

- **Positive:** Instant zero-friction entry on high-fatigue days; drastically simpler backend and frontend; zero exposure outside the local machine.
- **Trade-off:** If the user ever decides to expose the app over LAN or host it remotely in the future, authentication and TLS MUST be added before changing port bindings from `127.0.0.1`.
