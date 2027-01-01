# Fatigue Manager — UI & User Flows

> **Status:** Updated Architecture Baseline (Phase 3.1 Complete — MVP + Graphical Single-Day Timeline Complete; **Phase 4** Printable A4 Weekly PDF Export Next; see [ADR-006](adrs/006-activity-fatigue-checkins-over-impact-scale.md))  
> **Target Browser:** Desktop Google Chrome only (`localhost`, per NFR-4)  
> **Timezone & Locale:** `Pacific/Auckland` (NZST/NZDT, DST-aware) · `en-NZ` (per NFR-12)  
> **UX North Star:** Low cognitive load, calm light-mode ergonomics, rapid logging on high-fatigue days.

> **Iterative UX Note:** The screens, wireframes, and interaction flows in this document are an initial baseline rather than a fixed specification. Expect the UI and UX to evolve significantly through real-world use as the user learns what feels easiest and lowest-friction—especially on high-fatigue days. Treat the **principles** below (low cognitive load, calm visuals, minimal friction) as the stable north star, keep frontend views lightweight and loosely coupled from the API and data model so UI changes remain inexpensive, and update this document as flows evolve.

---

## 1. Low-Cognitive-Load Design Principles

When a user is experiencing high fatigue or a crash, dense forms, harsh glare, and cluttered dashboards create friction that causes logging to drop off right when the data matters most. The UI adheres to five core design principles:

1. **Calm Light Mode by Default (Low-Glare Paper Palette):**
   - Soft, warm off-white surfaces (e.g., `#F7F8FA` canvas, `#FFFFFF` cards, `#E2E7EE` subtle borders) rather than harsh high-glare contrast.
   - Soft charcoal primary text (`#1F2933`) and muted slate secondary text (`#5C6B7A`) for comfortable long-form reading on tired eyes.
   - Optional Dark Mode toggle available in the sidebar and Settings for dim evening environments.
2. **Calm, Meaningful Semantic Color Coding & Clear Expected-Outcome Labels:**
   - **Fatigue Scale (1–10):** Soft cool slate/sage at low fatigue (`1–3`) → muted amber (`4–6`) → warm terracotta/coral (`7–10`), avoiding neon red alarms. This is the **sole numeric rating scale** across the app (used for standalone check-ins as well as optional starting and mandatory ending activity check-ins).
   - **Activity Expected Outcomes (`kind`):** Framed clearly as **expected outcome** (not measured impact), helping surface discrepancies against actual fatigue shifts:
     - **Draining:** Warm amber/coral accent badge (`-` / expected drain cue)
     - **Restorative:** Calm sage/teal accent badge (`+` / expected recovery cue)
     - **Neutral:** Soft neutral slate accent badge (`~` / expected neutral cue)
   - **Daily Context (Non-Activity Factors):** Soft neutral lavender/slate pill badge (tag/note cue, no numeric rating or polarity) so day-level factors like `Illness` or `High stress` stand apart cleanly from activities.
   - **Upcoming Events:** Soft indigo/slate accent badge (calendar cue).
   - *(Note: Sleep quality/duration tracking is explicitly out of scope; if start-of-day fatigue baseline is desired, the user simply logs a check-in or adds a `"fatigue start of day"` template.)*
3. **2-Click High-Fatigue Check-In (+ 1-Click Undo):**
   - Recording a fatigue level never requires typing. Clicking a number (`1–10`) and clicking **Save** (or pressing `Enter`) completes a full timestamped check-in. Notes and retroactive date/time controls are strictly optional.
   - Because `/` intentionally hides the log feed, the calm save confirmation toast includes a **1-click Undo** action (e.g., `"Fatigue 8 saved · Undo"`) so foggy typos can be reverted immediately without navigating to `/today`.
4. **Progressive Disclosure:**
   - Common logging fields are immediately visible; optional fields (retroactive date toggle defaulting to `Today`, optional check-in time, same-day activity start/end times with automatic duration calculation and `"Times are an estimate"` toggle, notes) sit neatly tucked behind subtle toggles or inline controls so forms stay quiet.
5. **No Guilt / No Gamification:**
   - No streak counters, no "missed day!" warnings, and no red overdue badges. Gaps in logging are treated neutrally by charts and analytics.
6. **New Zealand Locale & Timezone Formatting (`en-NZ` / `Pacific/Auckland`):**
   - Document root uses `<html lang="en-NZ">`.
   - All human-facing dates, times, and numbers format via `Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', ... })` and `Intl.NumberFormat('en-NZ')` (never `en-US`).
   - Dates render day-first (e.g., `Wed, 30 Dec`, `30 Dec 2026`, numeric `30/12/2026` — never `Dec 30` or `MM/DD/YYYY`).
   - Times render in 24-hour `Pacific/Auckland` local time (`09:15`, `15:40`), automatically adjusting across NZST (`UTC+12`) and NZDT (`UTC+13`) daylight saving changes.
   - 7-day week views start on **Monday** (New Zealand convention).

---

## 2. Navigation & Screen Inventory

A clean, persistent left sidebar (desktop, `240px` wide) paired with a unified wide desktop content container (`max-w-[1600px]`, utilizing `1920×1080` displays cleanly without wasted side margins) across **6 MVP top-level views** (including **Data Check** added in Phase 1.6, plus a 7th **Patterns** view added in Post-MVP Phase 5 once analytical rules are finalized) and a subtle theme toggle at the bottom (along with a quiet dot indicator next to **Log** whenever an activity is currently in progress):

| Route | View Name | Phase | Primary Purpose |
|---|---|---|---|
| `/` | **Log** *(Default)* | **MVP (Phase 1 / 1.5 / 1.6)** | Distraction-free logging-only landing screen: 2-click fatigue check-in (with 1-click Undo toast and collapsed retroactive date option), quick activity logging (segmented `Start Now` \| `Log Completed` modes, defaulting to `Start Now`, expected outcome `Draining` \| `Restorative` \| `Neutral`, optional starting fatigue check-in + mandatory ending fatigue check-in when logging completed — each supporting inline `1–10` creation or attaching an existing check-in; same-day start/end times automatically calculate duration with no manual duration input and include `"Times are an estimate"`), the calm **In-Progress Activity** card when one is running, and a compact **collapsed-by-default** `"Add daily note / factor ▾"` quick-add strip (with a `"Copy from yesterday"` shortcut when applicable). Contains **no** log feed, upcoming events, chronological data-check warnings, or conversion banners to minimize cognitive load. |
| `/today` | **Today** | **MVP (Phase 1–2)** | Review-only daily workspace: today's day-level **Daily Context** pills/notes (with inline add/edit/delete), today's chronological log feed (showing both activity cards with start→end fatigue summaries + `est.` time badges AND check-ins with subtle linked-activity tags, with edit/delete), single-day upcoming events preview (next 7 days), and gentle post-event conversion cards for strictly past events (`event_date < today`). |
| `/timeline` | **Timeline** | **MVP (Phase 3 & 3.1)** | Unified chronological view with a persistent `List \| Chart` toggle in the header (defaulting to `List`). **List mode (Phase 3):** Day / 7-Day Week switcher combining day-level **Daily Context** pills/notes at the top of each day with fatigue check-ins (carrying subtle linked-activity tags), completed activities (showing expected outcome + start→end fatigue summary + `est.` time badges), upcoming events, and inline edit/delete actions. **Chart mode (Phase 3.1):** Strictly single-day graphical view (`Day \| 7-Day Week` selector hidden) sharing the app-wide `max-w-[1600px]` desktop container, plotting timed fatigue check-ins (`1–10` Y-axis with subtle `1–3` / `4–6` / `7–10` zone bands) against a `05:00–22:00` default daytime X-axis (auto-expanding for earlier/later entries, with a `Full 24h` toggle), paired with a label-aware multi-row completed-activity swimlane beneath (plus subtle vertical shading up into the fatigue plot), day-level Daily Context badges, vertical hover crosshair & tooltips, and a subtle **"Untimed entries"** strip below the chart. |
| `/data-check` | **Data Check** | **MVP (Phase 1.6)** | Top-level chronological data checker highlighting records that are out of chronological order—especially retroactive activities linked to out-of-order fatigue check-ins, overlapping activities, and date/time mismatches—with `est.` time context and direct inline **Edit** modals to fix activities or check-ins in place. |
| `/library` | **Activities & Events** | **MVP (Phase 1–2)** | Three tabs: (1) **Activity Library** (manage reusable templates with expected outcome `Draining` \| `Restorative` \| `Neutral`, optional category & default duration — no `1–5` impact), (2) **Daily Factors** (manage reusable non-activity factor labels such as Illness or High stress, with soft-archiving), and (3) **Upcoming Events** (add/edit strictly single-day future events and convert past events). |
| `/settings` | **Settings & Data** | **MVP (Phase 3) + Phase 4** | Configure theme (`light` / `dark`); view fixed NZ timezone/locale info (`Pacific/Auckland`, `en-NZ`); one-click **one-way Export JSON / CSV** (Phase 3, including `daily_context_entries`, `timesAreEstimated`, and linked activity check-in fields, clearly noting JSON import is out of scope and `docs/database-backup.md` / `pg_dump` is the sole restore path); **Printable A4 Weekly PDF Export** (Phase 4: choose start date + number of weeks to download a print-ready multi-week A4 PDF); quick reference for Antigravity read-only SQL analysis. *(Phase 5 adds finalized analytical threshold controls here.)* |
| `/patterns` | **Patterns** | **Post-MVP (Phase 5 — Deferred)** | Deferred until Phase 5 so trend charts (with day-level context factor annotations), expectation-vs-reality comparisons, crash rules, and lag matrices (with confounder filtering such as excluding illness days) are designed against real collected personal data and Phase 4 paper A4 analysis. |

---

## 3. Wireframe Concepts (Desktop)

### 3.1 Log View (`/`) — Default Landing Screen (Logging Only)
```text
+--------------------------------------------------------------------------+
|  SIDEBAR      |  LOG — Wed, 30 Dec                                       |
|               |                                                          |
|  * Log (•)    |  [ In-Progress Card — only shown when an activity is     |
|    Today      |    currently running; calm timestamp, no ticking clock ] |
|    Timeline   |  In progress: - Grocery shopping · Started 14:20         |
|    Data Check |               Start fatigue: 4                           |
|    Activities |  [ Finish Activity ]   [ Discard ]                       |
|    Settings   |                                                          |
|               |  +------------------------+  +-------------------------+ |
|               |  | QUICK FATIGUE CHECK-IN |  | ACTIVITY                | |
|               |  | [1][2][3][4][5]        |  | [ Start | Log Completed ] |
|               |  | [6][7][8][9][10]       |  | Expected:               | |
|               |  |                        |  | [Drain | Restore | Neut]| |
|               |  | Date: Today (▾)        |  | Search or pick template | |
|               |  | Note (optional)...     |  |  • Grocery shopping     | |
|               |  |                        |  |  • Light reading (~)    | |
|               |  |                        |  |  + One-off activity...  | |
|               |  |                        |  |                         | |
|               |  |                        |  | Start check-in (opt) ▾  | |
|               |  |                        |  |  [New 1-10 | Existing]  | |
|               |  |                        |  | End check-in (required) | |
|               |  |                        |  |  [New 1-10 | Existing]  | |
|               |  |                        |  |  [1][2][3][4][5]        | |
|               |  |                        |  |  [6][7][8][9][10]       | |
|               |  |                        |  | Date: Today (+ times ▾) | |
|               |  |         [ Save Entry ] |  |        [ Log Activity ] | |
|               |  +------------------------+  +-------------------------+ |
|               |                                                          |
|               |  [ + Add daily note / factor (e.g. illness, stress) ▾ ]   |
|               |  (Collapsed by default; expands inline to pick a reusable|
|               |   factor or one-off title + optional note, retroactive   |
|               |   date, or click "Copy from yesterday: Illness")         |
|  [Light/Dark] |       [ Calm toast: "Activity logged · Undo" ]           |
+--------------------------------------------------------------------------+
```
*(No log feed, no upcoming events, no migration notices, and no post-event banners appear on `/`. By default the activity card opens in **Start Now** mode showing the optional Starting check-in `[New 1–10 | Existing]` + `[ Start Activity ]`; switching to **Log Completed** reveals the mandatory Ending check-in selector and optional date/times controls shown above. Daily Context stays tucked into a single collapsed disclosure row until clicked so `/` remains visually quiet.)*

### 3.2 Today View (`/today`) — Review-Only Daily Overview
```text
+--------------------------------------------------------------------------+
|  SIDEBAR      |  TODAY — Wed, 30 Dec                                     |
|               |                                                          |
|    Log        |  [ Gentle Banner - only shown if past events pending ]   |
|  * Today      |  "Dentist Appointment (29 Dec) passed. Log as activity?" |
|    Timeline   |  [ Log Activity ]   [ Dismiss ]                          |
|    Data Check |                                                          |
|    Activities |  DAILY CONTEXT:  [Illness: head cold ×]  [High stress ×] |
|    Settings   |                  [ + Add ]  [ Copy from yesterday ]      |
|               |                                                          |
|               |  +-----------------------------------------------------+ |
|               |  | TODAY'S LOG               | COMING UP (NEXT 7 DAYS) | |
|               |  | 09:15 Fatigue 4           | 01 Jan Family lunch (-) | |
|               |  |       [Start · Errands]   | 03 Jan Team offsite (~) | |
|               |  | 11:00 - Errands (45m)     |                         | |
|               |  |       Fatigue 4 -> 6 (+2) |                         | |
|               |  | 11:45 Fatigue 6           |                         | |
|               |  |       [End · Errands]     |                         | |
|               |  | 13:30 + Quiet rest (30m)  |                         | |
|               |  |       End fatigue: 4      |                         | |
|               |  | 14:00 Fatigue 4           |                         | |
|               |  |       [End · Quiet rest]  |                         | |
|               |  | (Edit / Delete inline)    |          [ + Add Event ]| |
|  [Light/Dark] |  +-----------------------------------------------------+ |
+--------------------------------------------------------------------------+
```

### 3.3 Timeline View (`/timeline`) — Graphical Single-Day Chart Mode *(Phase 3.1)*
> **Mode Behavior:** The `[ List | Chart ]` toggle stays visible in the Timeline header at all times and defaults to **List**. The `[ Day | 7-Day Week ]` selector is shown **only in List mode** and does not affect **Chart** mode, which is strictly single-day (per FR-4 and because sleep shifts fatigue across calendar days). Editing/deleting and upcoming events remain in List mode so Chart mode stays calm and uncluttered.
```text
+--------------------------------------------------------------------------+
|  SIDEBAR      |  TIMELINE — Wed, 30 Dec      [ List | *Chart ]           |
|               |                              [<] [Today] [>] [2026-12-30]|
|    Log        |  DAILY CONTEXT:  [Illness: head cold]  [High stress]     |
|    Today      |  +----------------------------------------------------+  |
|  * Timeline   |  | [ *05:00–22:00 | Full 24h ]          Calm Legend   |  |
|    Data Check |  | Fatigue (1–10)                 (subtle zone bands) |  |
|    Data Check |  | 10 | · · · · · · · · · · · · · · · · · · · · (7-10)|  |
|    Activities |  |  8 |                ░●░                            |  |
|    Settings   |  |  6 | · · · · · · ░●░/·\· · · · · · · · · · · (4-6) |  |
|               |  |  4 |      ●-----/░ ░   \░   ░●                     |  |
|               |  |  2 | · · · · · · · · · ·\░●░/· · · · · · · · (1-3) |  |
|               |  |  1 +-----------------------------------------------+  |
|               |  | Activities (label-aware staggered swimlane)        |  |
|               |  |    |   [] Walk     [ Errands ]      [ Rest ]       |  |
|               |  |    |      [] Breakfast    [ Reading (est.) ]       |  |
|               |  |    +----+----+----+----+----+----+----+----+----+  |  |
|               |  |   05:00 07:00 09:00 11:00 13:00 15:00 ...  22:00   |  |
|               |  |                                                    |  |
|               |  |  (Vertical hover crosshair + tooltip: score, time  |  |
|               |  |   range, duration, est. badge, Fatigue 4 -> 6)     |  |
|               |  +----------------------------------------------------+  |
|               |  Untimed entries (1): Fatigue 5 · Switch to List to edit |
|  [Light/Dark] |                                                          |
+--------------------------------------------------------------------------+
```

### 3.4 Patterns View (`/patterns`) — *Provisional Concept (Deferred to Post-MVP Phase 5)*
> **Deferred:** Exact multi-day chart layouts (7d/30d/90d aggregated avg/peak/min trends, rolling baselines, day-level context annotations), crash thresholds, and lag matrix columns (including confounder filtering such as excluding illness days, crash %, and restorative recovery metrics) will be finalized before Phase 5 once real-world personal data and Phase 4 A4 paper printouts are reviewed. This complements Phase 3.1's single-day intra-day chart on `/timeline`.
```text
+--------------------------------------------------------------------------+
|  PATTERNS & DISCOVERY              Range: [ 7d | 30d | 90d | Custom ]    |
|                                                                          |
|  +--------------------------------------------------------------------+  |
|  | FATIGUE TREND & CRASH DAYS          Day markers: [Illness] [Stress]|  |
|  |  10 |                * (Crash)                                     |  |
|  |   8 | - - - - - - - -+- - - - - - - - - - (Crash threshold: 8)     |  |
|  |   6 |       /\      / \        /\                                  |  |
|  |   4 |  /\  /  \____/   \______/  \   (dashed: 14d rolling baseline)|  |
|  |   2 | /  \/        [Illness]                                       |  |
|  +--------------------------------------------------------------------+  |
|                                                                          |
|  +-----------------------------+  +------------------------------------+ |
|  | TIME-OF-DAY PROFILE         |  | CRASH & TRIGGER LAG MATRIX         | |
|  | Morning    ████░░  3.8 avg  |  | Filter: [Draining] [Restorative]   | |
|  | Afternoon  ██████  5.6 avg  |  | Exclude days: [ None ▾ ] (Illness) | |
|  | Evening    ███████ 6.4 avg  |  | Activity     n  D+0  D+1  D+2  D+3 | |
|  | Night      █████░  5.1 avg  |  | Long drive   5  +1.2 +2.8 +1.9 +0.4| |
|  |                             |  | Grocery run  8  +0.9 +1.4 +0.3  0.0| |
|  |                             |  | 30m rest    11  -0.4 -1.1 -0.6 -0.2| |
|  |                             |  | (Values = avg delta vs baseline)   | |
|  +-----------------------------+  +------------------------------------+ |
+--------------------------------------------------------------------------+
```

---

## 4. Key User Flows

### 4.1 High-Fatigue Quick Check-In Flow
```mermaid
flowchart LR
    Open["Open Log View (/)"] --> Tap["Click Fatigue Level (1-10)"]
    Tap --> Opt{"Add optional details?"}
    Opt -->|"No (High-fatigue fast path)"| Save["Click Save / Press Enter"]
    Opt -->|"Yes"| Extras["Adjust date/time or add note"] --> Save
    Save --> Confirm["Calm toast confirmation with 1-click Undo +\nUpdates Today & Timeline caches"]
```
*(When logging retroactively for an earlier `entry_date`, the user picks the target date and optional 24h time; `recorded_at` is stored purely as an audit log of when the entry was logged, so Today and Timeline display `occurred_at` when set or `—` when untimed rather than showing today's audit clock time.)*

### 4.2 Upcoming Event → Logged Activity Conversion Flow (Strictly Single-Day)
```mermaid
flowchart TD
    Add["User adds Single-Day Event\n(title, single event_date, expected outcome kind)"] --> Wait["Visible on Today (/today) & Timeline\nwhile event_date >= today"]
    Wait --> Pass["Event calendar date strictly passes\n(event_date < today, status still 'upcoming')"]
    Pass --> Prompt["Gentle conversion card appears\non Today (/today) & Events views"]
    Prompt --> Choice{"User action"}
    Choice -->|"Log as Activity"| Modal["Prefilled form:\nConfirm expected outcome kind,\noptional start check-in + mandatory end check-in (new or existing),\nsame-day start/end times (auto duration + est. toggle) & notes"]
    Modal --> Commit["POST /events/:id/convert\nCreates check-in(s) + completed activity_log + marks event 'converted'"]
    Commit --> Patterns["Feeds into Today, Timeline, A4 PDF &\n(Phase 5) Analytics"]
    Choice -->|"Happened, don't log"| DoneNoLog["Mark 'completed_without_log'"]
    Choice -->|"Cancelled"| Cancel["Mark 'cancelled'"]
```

### 4.3 Logging an Activity (Strictly Single-Day, Auto Duration, Estimated Times & Linked Check-Ins)
1. On the default **Log** view (`/`), the user selects **Start Now** (default, left) or **Log Completed** (right) mode and expected outcome **Draining**, **Restorative**, or **Neutral** (defaults to Draining; one click switches expected outcome).
2. The user either clicks a frequent/filtered chip from the **Activity Library** (instantly prefilling expected outcome `kind` and `category` when defined on the template) OR types a new custom name for a one-off entry.
3. **Reusable Fatigue Check-In Selector (used for Start [optional] and End [mandatory]):**
   - Supports **Create New** (quick `1–10` tap picker + optional short note) **or** **Use Existing** (lists check-ins on the selected `activity_date`, ordered most recent first — e.g., to attach a recent standalone check-in or the previous back-to-back activity's ending check-in without double-logging).
   - Starting check-in is collapsed/optional by default so back-to-back activities never require double check-ins.
4. **Path A — Instant Completed Log (Current or Retroactive):** The user switches to **Log Completed** mode, optionally records or attaches a starting fatigue check-in, records or attaches the **mandatory** ending fatigue check-in (`1–10`), optionally expands the collapsed `Date: Today` / category / same-day start & end times / `"Times are an estimate"` toggle / note controls (supporting retroactive logging — **no manual duration input**, as duration is automatically calculated and previewed whenever start and end times are supplied; activities crossing midnight are not supported), and clicks **Log Activity** (receiving a calm toast with 1-click **Undo**, which deletes the activity and any brand-new check-in(s) created by that save while keeping any pre-existing attached check-in untouched).
5. **Path B — Start Now, Finish Later (Default):** In the default **Start Now** mode, the user optionally records or attaches a starting fatigue check-in, and clicks **Start Activity** (no ending check-in yet). If another activity is already in progress, a calm prompt asks the user to **Finish** or **Discard** the current activity before starting the new one. Otherwise, the activity is saved immediately as `in_progress` with an accurate `started_at` timestamp (and optional `category` snapshot + optional `start_fatigue_entry_id`) and appears in the calm **In-Progress** card at the top of `/` showing only `"Started HH:mm"` (or `"Started dd MMM, HH:mm"` if from an earlier day, plus `"Start fatigue: N"` if recorded — never a ticking clock).
6. When ready to finish (whether right away or later after returning home), the user clicks **Finish Activity**, reviews or edits same-day `started_at` and `ended_at` (which defaults to now and automatically calculates and displays duration in minutes with **no manual duration field**), optionally toggles `"Times are an estimate"` if times had to be approximated, optionally adds/changes/clears the starting fatigue check-in, records or attaches the **mandatory ending fatigue check-in** (`1–10`), optionally sets/adjusts `category` or adds notes, and saves. If an in-progress activity has been open unusually long (e.g., `> 6` hours or started on an earlier day), the Finish modal surfaces a calm cue (`"Started earlier — double-check end time"`) plus a 1-click `"Use typical duration"` shortcut when linked to a template with `default_duration_minutes` (setting `ended_at = started_at + default_duration_minutes`, clamped to the same day). If started by mistake or forgotten, clicking **Discard** removes the in-progress activity cleanly while **keeping** any starting fatigue check-in intact as a standalone check-in.
7. *(Optional convenience)* When typing a one-off activity, a subtle checkbox `"Also save to Activity Library"` lets the library grow organically without extra navigation.

### 4.4 Start Now → Finish Later Activity Flow
```mermaid
flowchart TD
    Pick["Select library template or\nenter ad-hoc activity + expected outcome\n(+ optional start check-in: new or existing)"] --> Check{"Another activity\nalready in progress?"}
    Check -->|"Yes"| Resolve["Prompt user:\nFinish or Discard current activity first"]
    Check -->|"No"| Start["POST /activity-logs/start\nSaves status='in_progress' + exact started_at\n(+ optional start_fatigue_entry_id)"]
    Start --> Active["Calm card on Log (/):\n'Started 14:20' (no ticking timer)\nPersists across browser reloads"]
    Active --> Action{"Later user action"}
    Action -->|"Finish Activity"| FinishForm["Finish form:\nsame-day started_at & ended_at editable,\nduration auto-calculated (no manual input),\noptional 'Times are an estimate' toggle,\noptional start check-in edit,\nmandatory end check-in (new 1-10 or existing) + notes"]
    FinishForm --> Complete["POST /activity-logs/:id/finish\nLinks end_fatigue_entry_id & marks status='completed'"]
    Complete --> Analytics["Now appears in Today, Timeline, A4 PDF &\n(Phase 5) Analytics"]
    Action -->|"Discard"| Delete["DELETE /activity-logs/:id\nRemoves activity cleanly;\nkeeps any start check-in as standalone"]
```

### 4.5 Logging Daily Context (Non-Activity Factors & Copy from Yesterday)
1. On the default **Log** view (`/`), the **Daily Context** section sits neatly collapsed (`+ Add daily note / factor (e.g. illness, stress) ▾`) beneath the Fatigue and Activity cards so `/` stays calm and uncluttered.
2. Expanding it lets the user either:
   - Click a reusable factor chip from the **Daily Factors** library (e.g., `Illness`, `High stress`, `Migraine`) or type a one-off custom label (with a subtle `"Also save as reusable factor"` checkbox), optionally add free-text notes and/or adjust the date (`Date: Today` by default), and click **Save** (receiving a calm toast with 1-click **Undo** — no rating required), **or**
   - Click the lightweight **"Copy from yesterday"** button (shown only when the previous calendar day has daily context entries, previewing their labels, e.g. `"Copy from yesterday: Illness"`) to carry ongoing multi-day conditions forward cleanly without creating duplicates.
3. On **Today** (`/today`) and **Timeline** (`/timeline`), daily context entries render as calm day-level pills/items at the top of the day (rather than clock-time entries) with inline edit, delete, and add actions. Reusable factor labels are managed (create, edit, soft-archive, restore) in the **Daily Factors** tab on `/library`.

### 4.6 Chronological Data Checker Flow (`/data-check`, Phase 1.6)
1. The user opens **Data Check** from the left sidebar (never shown as an intrusive banner on `/`).
2. The page fetches `GET /api/v1/data-checks/chronology` (optionally scoped by date range) and displays either a calm all-clear state or a concise list of chronological anomalies—highlighting out-of-order linked start/end fatigue check-ins, overlapping completed activities, and date/time mismatches (alongside an `Est.` badge whenever `times_are_estimated = true`).
3. Clicking **Edit** on any flagged activity or check-in opens the standard edit modal directly in place; saving immediately refreshes the checker so resolved issues disappear cleanly.

### 4.7 Timeline Graphical Single-Day Chart Flow (`/timeline`, Phase 3.1)
1. Opening **Timeline** (`/timeline`) defaults to **List** mode (showing the `Day | 7-Day Week` selector and chronological day cards). The `[ List | Chart ]` toggle remains visible in the header at all times.
2. Clicking **Chart** switches to the single-day graphical view for the active `anchorDate` (hiding the `Day | 7-Day Week` selector, which applies only to List mode, while keeping the unified `max-w-[1600px]` desktop container width consistent). Stepping `Prev` / `Today` / `Next` or using the date picker moves one calendar day at a time while keeping the consistent **`05:00–22:00`** daytime X-axis (auto-expanding to whole hours only if an entry falls before `05:00` or after `22:00`, with a one-click **`Full 24h`** toggle in the chart header).
3. The chart renders day-level **Daily Context** badges, the `1–10` fatigue curve over subtle `1–3` / `4–6` / `7–10` horizontal zone bands, subtle vertical activity shading behind the curve, and the aligned **Activities** swimlane directly underneath (solid bars for exact times, dashed outline for `times_are_estimated = true`, point/pin markers for start-time-only activities, and label-aware multi-row staggering so wide bars show labels inside while narrow bars and pins show labels outside-right—flipping outside-left near the right edge—without hiding or overlapping any label).
4. Hovering any fatigue point or activity bar/marker surfaces a subtle vertical crosshair spanning both tracks alongside a rich tooltip with full details (time/range, `est.` indicator, auto-calculated duration, expected outcome, start→end fatigue summary, linked-activity tags, category, and notes).
5. If the day contains retroactive untimed fatigue check-ins (`occurred_at IS NULL`) or untimed completed activities (`started_at IS NULL`), they stay off the clock X-axis and appear cleanly in a subtle **"Untimed entries"** strip beneath the chart with a quick switch back to **List** mode for editing or viewing upcoming events.

### 4.8 Printable A4 Weekly PDF Export Flow *(Phase 4 — Provisional / Iterative)*
1. On **Settings & Data** (`/settings`, and optionally linked from **Timeline**), the user chooses a **start date** (anchored to its `en-NZ` Monday-start week) and a **number of weeks** to export.
2. Clicking **Export Weekly PDF (A4)** triggers a direct download from `GET /api/v1/export/pdf?startDate=...&weeks=...`, generating a single ink-friendly **A4** (`210mm × 297mm`) `.pdf` with each Monday–Sunday week placed on dedicated page(s).
3. *(Iterative note)* Initial print layout starts with daily fatigue check-ins, completed activities (expected outcome, times + `est.` marker, auto-calculated duration, start→end fatigue, notes), daily context factors, optional daily summary stats, and margin space for handwritten paper analysis—and is expected to evolve once the user prints and reviews real weeks on paper.

---

## 5. Empty States & Small-Sample Guardrails

- **New Database / First Week:** Trend charts and Trigger Analysis show calm, informative guidance (e.g., *"Log at least 3 days of fatigue check-ins to establish your rolling baseline"* and *"Activities appear in lag analysis after 2+ occurrences"*).
- **Low Sample Sizes (`n < 3`):** Trigger matrix rows with fewer than 3 occurrences display a subtle `"Low sample (n=2)"` badge so early coincidences are never mistaken for strong patterns.
- **Unlogged Days & Untimed Entries:** Both the Phase 3.1 single-day Timeline chart and Phase 5 multi-day trend charts handle missing data neutrally without plotting false `0` fatigue values (a missing day or unlogged hour is *unknown*, never `0` fatigue). On the Phase 3.1 single-day chart, untimed entries are never placed at invented fallback clock times—they appear in the subtle **"Untimed entries"** strip below the chart.
