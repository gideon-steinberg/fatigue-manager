# Phase 3.1 Completion Report — Graphical Single-Day Timeline View

- **Date Completed:** 2027-01-01
- **Status:** Complete (all Phase 3.1 exit criteria and desktop legibility refinements verified against isolated `fatigue-e2e` stack; zero backend/schema changes; changes left uncommitted in working tree per workflow rules)
- **Roadmap Reference:** [Project Scaffolding Blueprint & Roadmap](../project-scaffolding.md)
- **Prior Report:** [Phase 3 Completion Report](phase-3-completion-report.md)
- **Next Phase:** Phase 4 (Pre-Analytics Print Export) — Printable A4 Weekly PDF Export

---

## 1. Executive Summary

Phase 3.1 enhances `/timeline` with a calm, high-legibility single-day intra-day graphical chart alongside the existing Phase 3 chronological list view, reusing `GET /api/v1/timeline?from=YYYY-MM-DD&to=YYYY-MM-DD` with zero database migrations, zero API changes, and zero new third-party dependencies:

1. **Persistent `List | Chart` Header Toggle, Mode Rules & Wide Desktop Layout:** Added a persistent `List | Chart` segmented toggle to `/timeline` (defaulting to `List`). In `Chart` mode, the `Day | 7-Day Week` selector hides automatically (applying strictly to `List` mode), the desktop content container expands up to `max-w-[1600px]` (reverting to `max-w-5xl` in `List` mode and on all other screens), date navigation steps one calendar day at a time around `anchorDate`, and switching back to `List` preserves `anchorDate` and the prior `Day | 7-Day Week` selection.
2. **Pure `Pacific/Auckland` Chart Model, `05:00–22:00` Daytime Window & Label-Aware Multi-Row Swimlane:** Implemented `timelineDayChartModel.ts` to project timestamps in `Pacific/Auckland` wall-clock time (`getNzTimeParts`), sort fatigue check-ins chronologically by UTC epoch (handling NZST ↔ NZDT spring-forward and fall-back transitions cleanly), separate timed vs. untimed entries defensively, default the X-axis to a consistent `05:00–22:00` daytime window (aligned with a `21:00 → 05:00` sleep cycle, automatically expanding to enclosing whole hours when an entry occurs before `05:00` or after `22:00`, with a one-click `Full 24h` toggle), adapt tick spacing between 1-hour and 2-hour intervals, and compute label-aware pixel-space swimlane row packing so every timed activity displays a non-overlapping readable label.
3. **Calm Shared-X-Axis Single-Day Chart (`TimelineDayChart.tsx`):** Built a 1:1 CSS-pixel responsive custom SVG chart (using a `requestAnimationFrame`-guarded `ResizeObserver`) with generous desktop proportions (`300px` fatigue plot, `28px` activity bars, `38px` swimlane rows), crisp `13px` auxiliary typography (`12px` zone labels), horizontal `Fatigue (1–10)` and `Activities` track headers, subtle `1–3` / `4–6` / `7–10` horizontal zone bands, translucent vertical activity shading projecting up behind the fatigue curve, clean fatigue dots (without overlaid score labels), color-coded expected-outcome swimlane bars and start-only diamond pins (dashed stroke for `timesAreEstimated = true`), always-visible activity labels omitting redundant expected-outcome prefix symbols (`−` / `+` / `~`) in the Activities track (inside wide bars; outside-right or flipped outside-left near the right edge for narrow bars and pins, with combined bar+label hover hit targets), day-level Daily Context badges, a vertical hover crosshair + clamped rich hover/focus tooltips, full light/dark theme token support, neutral empty-day rendering (never plotting `0`), and a subtle **"Untimed entries"** strip beneath the chart with a quick **"Switch to List to edit"** button.

---

## 2. Deliverables Implemented

### 2.1 Styling, Layout & Pure Chart Model (`apps/web`)
- `apps/web/src/styles/index.css` — Added `--chart-grid` token for both calm light mode (`#e6ebf1`) and dark mode (`#273140`).
- `apps/web/src/components/Layout.tsx` — Added `LayoutOutletContext` (`setWideLayout`) so Chart mode expands to `max-w-[1600px]` (`px-8` padding) while narrow form/list screens stay at `max-w-5xl`.
- `apps/web/src/components/timelineDayChartModel.ts` — Added `isoToNzMinutesOfDay()`, `computeChartTimeWindow()`, `buildHourTicks()`, `estimateActivityLabelWidthPx()`, `packActivitySwimlane()`, `layoutActivitySwimlane()`, and `buildTimelineDayChartModel()`.

### 2.2 Graphical Timeline UI (`apps/web`)
- `apps/web/src/components/TimelineDayChart.tsx` — Implemented the 1:1 CSS-pixel SVG chart, `05:00–22:00 | Full 24h` header toggle (plus subtle `Showing HH:00–HH:00` auto-expanded badge), horizontal `Fatigue (1–10)` and `Activities` section headers, horizontal fatigue zone bands, translucent vertical activity shading, label-aware staggered activity swimlane (span bars + start-only pins with clean text labels omitting `−` / `+` / `~` symbols), Daily Context badges, vertical hover crosshair, clamped HTML hover/focus tooltips (`FatigueTooltipContent`, `ActivityTooltipContent`), neutral empty/partial-data states, and the **"Untimed entries"** strip.
- `apps/web/src/pages/TimelinePage.tsx` — Added persistent `List | Chart` view toggle (`timeline-view-list`, `timeline-view-chart`), hid `Day | 7-Day Week` in `Chart` mode, switched single-day range/stepping and wide layout automatically in `Chart` mode, persisted the selected `05:00–22:00 | Full 24h` chart time window across day navigation, and preserved `anchorDate` and prior `List` granularity across mode switches.

### 2.3 Automated Tests & Documentation
- `apps/web/src/components/__tests__/timelineDayChartModel.test.ts` — Added 16 pure unit tests covering NZDT/NZST/midnight boundaries, NZ spring-forward (`2026-09-27`) and fall-back (`2026-04-05`) DST transitions, `05:00–22:00` default window + early/late auto-expansion + `Full 24h`, adaptive 1-hour / 2-hour ticks, timed vs. untimed partitioning, defensive `in_progress` exclusion, minute-space overlap packing, and pixel-space label-aware staggering (inside wide spans, outside-right short spans, outside-left right-edge flipping, and start-only pins).
- `apps/web/src/components/__tests__/TimelineDayChart.test.tsx` — Added 4 component tests verifying default `05:00–22:00` axes + `Full 24h` toggle, auto-expansion for pre-`05:00` / post-`22:00` entries, horizontal track headers, zone bands, Daily Context badges, dashed estimated bars, always-visible activity & pin labels (with short back-to-back row staggering), hover crosshair + tooltips, absence of score text above fatigue dots, `"Untimed entries"` strip + `"Switch to List to edit"` callback, and neutral empty-day rendering.
- `apps/web/src/__tests__/App.test.tsx` — Updated `/timeline` test to verify persistent `List | Chart` toggle, wide container toggle (`data-wide`), hiding `Day | 7-Day Week` in `Chart` mode, single-day navigation labels, and restoration on returning to `List`.
- `tests/e2e/specs/07-timeline.spec.ts` — Extended with Phase 3.1 Chart mode E2E coverage (wide layout toggle, `05:00–22:00` default hourly ticks + `Full 24h` toggle, horizontal track headers, zone bands, Daily Context badges, fatigue curve + hover crosshair & tooltip without dot score labels, short back-to-back label staggering, dashed estimated activity bar + overlap row stacking + vertical band + start-only pin with visible label + activity tooltip, untimed entries strip, exclusion of upcoming events & in-progress activities, single-day `Next`/`Prev` navigation, neutral empty day, dark-mode toggle, and returning to `List`).
- Living docs updated: `docs/project-scaffolding.md`, `docs/requirements.md`, `docs/ui-flows.md`, `docs/testing-and-e2e.md`, and `README.md`.

---

## 3. Verification Evidence

All automated verification executed strictly against the isolated ephemeral `fatigue-e2e` test stack (never touching `fatigue_pgdata` or `127.0.0.1:8080`, per NFR-13):

| Gate | Command / Check | Result |
|---|---|---|
| TypeScript check | `pnpm typecheck` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| Lint & formatting | `pnpm lint` (`eslint . && prettier --check .`) | **PASS** (0 errors, 0 warnings) |
| Unit & component tests | `pnpm test:unit` | **PASS** — 53/53 (`shared`: 18, `api`: 9, `web`: 26) |
| Production build | `pnpm build` | **PASS** (`@fatigue/shared`, `apps/api`, `apps/web`) |
| API & DB integration tests | `scripts/run-integration.ps1` (ephemeral `fatigue_manager_test`, no backend changes) | **PASS** — 27/27 (`phase0`: 8, `phase1`: 7, `phase16`: 5, `phase2`: 3, `phase3`: 4) |
| Full Playwright E2E suite | `scripts/run-e2e.ps1` (freshly rebuilt `fatigue-e2e`, strict hygiene) | **PASS** — 20/20 across `01`–`08` (29.7s) |

---

## 4. Design Notes

- **Custom 1:1 CSS-Pixel Responsive SVG (Zero New Dependencies):** Implementing `TimelineDayChart` directly with SVG + CSS custom properties and a `requestAnimationFrame`-guarded `ResizeObserver` delivers crisp unscaled typography at every desktop width (`1440px`, `1920px+`), exact shared-X-axis alignment across the fatigue plot, translucent vertical activity shading, and dynamically sized multi-row activity swimlane with zero third-party charting dependencies and zero Playwright runtime hygiene warnings.
- **Daytime Default (`05:00–22:00`) + Auto-Expansion + `Full 24h`:** Centering the default axis on the user's waking hours reclaims ~40% of horizontal width previously spent on empty sleep hours while keeping day-to-day horizontal scale consistent; days with pre-`05:00` or post-`22:00` entries expand automatically to enclosing whole hours so no data is ever clipped, and `Full 24h` remains one click away.
- **Clean Activity Labels Without Redundant Symbols:** Because each activity bar/pin and its vertical shading band are already color-coded by expected outcome (`draining` | `restorative` | `neutral`, backed by the legend and tooltips), the expected-outcome prefix symbol (`−` / `+` / `~`) was removed from swimlane activity label text to reduce visual noise and fit more labels cleanly.
- **Zero Backend / Schema Changes:** Reused Phase 3's `GET /api/v1/timeline` endpoint unchanged; no new migrations or views were needed.
- **Working Tree:** Per `AGENTS.md`, all changes remain uncommitted in the working tree for user validation before initiating a commit.
