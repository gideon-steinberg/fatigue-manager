# Fatigue Manager — UI & User Flows

> **Status:** Architecture Baseline  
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
2. **Calm, Meaningful Semantic Color Coding & Clear Polarity Labels:**
   - **Fatigue Scale (1–10):** Soft cool slate/sage at low fatigue (`1–3`) → muted amber (`4–6`) → warm terracotta/coral (`7–10`), avoiding neon red alarms.
   - **Draining Activities:** Warm amber/coral accent badge (`-` / downward capacity cue), with the `1–5` scale labeled **Drain (`1` mild → `5` extreme)**.
   - **Restorative Activities:** Calm sage/teal accent badge (`+` / recovery cue), with the `1–5` scale labeled **Recovery (`1` light → `5` deep)**.
   - **Daily Context (Non-Activity Factors):** Soft neutral lavender/slate pill badge (tag/note cue, no numeric rating or polarity) so day-level factors like `Illness` or `High stress` stand apart cleanly from activities.
   - **Upcoming Events:** Soft indigo/slate accent badge (calendar cue).
   - **Crash / PEM Flare:** Subtle distinct marker (e.g., warm rose outline + crisp pill label) without flashing alerts.
   - *(Note: Sleep quality/duration tracking is explicitly out of scope; if start-of-day fatigue baseline is desired, the user simply logs a morning check-in or adds a `"fatigue start of day"` template.)*
3. **2-Click High-Fatigue Check-In (+ 1-Click Undo):**
   - Recording a fatigue level never requires typing. Clicking a number (`1–10`) and clicking **Save** (or pressing `Enter`) completes a full timestamped check-in. Notes and the `Crash / PEM flare` toggle are strictly optional.
   - Because `/` intentionally hides the log feed, the calm save confirmation toast includes a **1-click Undo** action (e.g., `"Fatigue 8 saved · Undo"`) so foggy typos can be reverted immediately without navigating to `/today`.
4. **Progressive Disclosure:**
   - Common logging fields are immediately visible; optional fields (retroactive date toggle defaulting to `Today`, duration, exact time-of-day override, notes) sit neatly tucked behind subtle toggles or inline controls so forms stay quiet.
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

A clean, persistent left sidebar (desktop) with **5 MVP top-level views** (plus a 6th **Patterns** view added in Post-MVP Phase 4 once analytical rules are finalized) and a subtle theme toggle at the bottom (along with a quiet dot indicator next to **Log** whenever an activity is currently in progress):

| Route | View Name | Phase | Primary Purpose |
|---|---|---|---|
| `/` | **Log** *(Default)* | **MVP (Phase 1)** | Distraction-free logging-only landing screen: 2-click fatigue check-in (with 1-click Undo toast and collapsed retroactive date option), quick draining/restorative activity logging (segmented `Log Completed` \| `Start Now` modes), the calm **In-Progress Activity** card when one is running, and a compact **collapsed-by-default** `"Add daily note / factor ▾"` quick-add strip (with a `"Copy from yesterday"` shortcut when applicable). Contains **no** log feed, upcoming events, or conversion banners to minimize cognitive load. |
| `/today` | **Today** | **MVP (Phase 1–2)** | Review-only daily workspace: today's day-level **Daily Context** pills/notes (with inline add/edit/delete), today's completed log feed (with edit/delete), single-day upcoming events preview (next 7 days), and gentle post-event conversion cards for strictly past events (`event_date < today`). |
| `/timeline` | **Timeline** | **MVP (Phase 3)** | Unified chronological view (Day / 7-Day Week switcher) combining day-level **Daily Context** pills/notes at the top of each day with fatigue check-ins, completed draining & restorative activities, manual crash flags, and upcoming events. |
| `/library` | **Activities & Events** | **MVP (Phase 1–2)** | Three tabs: (1) **Activity Library** (manage reusable draining & restorative templates), (2) **Daily Factors** (manage reusable non-activity factor labels such as Illness or High stress, with soft-archiving), and (3) **Upcoming Events** (add/edit strictly single-day future events and convert past events). |
| `/settings` | **Settings & Data** | **MVP (Phase 3)** | Configure theme (`light` / `dark`); view fixed NZ timezone/locale info (`Pacific/Auckland`, `en-NZ`); one-click **one-way Export JSON / CSV** (including `daily_context_entries`, clearly noting JSON import is out of scope and `docs/database-backup.md` / `pg_dump` is the sole restore path); quick reference for Antigravity read-only SQL analysis. *(Phase 4 adds finalized analytical threshold controls here.)* |
| `/patterns` | **Patterns** | **Post-MVP (Phase 4 — Deferred)** | Deferred until the final phase so trend charts (with day-level context factor annotations), crash rules, and lag matrices (with confounder filtering such as excluding illness days) are designed against real collected personal data. |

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
|    Activities |  [ Finish Activity ]   [ Discard ]                       |
|    Settings   |                                                          |
|               |  +------------------------+  +-------------------------+ |
|               |  | QUICK FATIGUE CHECK-IN |  | ACTIVITY                | |
|               |  | [1][2][3][4][5]        |  | [ Log Completed | Start ] |
|               |  | [6][7][8][9][10]       |  | [ Draining | Restorative] |
|               |  |                        |  | Search or pick template | |
|               |  | [ ] Crash / PEM flare  |  |  • Grocery shopping (3) | |
|               |  | Date: Today · Aftn (▾) |  |  • Physio session (—)   | |
|               |  | Note (optional)...     |  |  + One-off activity...  | |
|               |  |                        |  |                         | |
|               |  |                        |  | Drain (1-5): [1][2][3]  | |
|               |  |                        |  |              [4][5]     | |
|               |  |                        |  | Date: Today (+ times ▾) | |
|               |  |         [ Save Entry ] |  |        [ Log Activity ] | |
|               |  +------------------------+  +-------------------------+ |
|               |                                                          |
|               |  [ + Add daily note / factor (e.g. illness, stress) ▾ ]   |
|               |  (Collapsed by default; expands inline to pick a reusable|
|               |   factor or one-off title + optional note, retroactive   |
|               |   date, or click "Copy from yesterday: Illness")         |
|  [Light/Dark] |       [ Calm toast: "Fatigue 6 saved · Undo" ]           |
+--------------------------------------------------------------------------+
```
*(No log feed, no upcoming events, and no post-event banners appear on `/`. Switching the activity card to **Start** hides the Drain/Recovery rating and shows `[ Start Activity ]`. Daily Context stays tucked into a single collapsed disclosure row until clicked so `/` remains visually quiet.)*

### 3.2 Today View (`/today`) — Review-Only Daily Overview
```text
+--------------------------------------------------------------------------+
|  SIDEBAR      |  TODAY — Wed, 30 Dec                                     |
|               |                                                          |
|    Log        |  [ Gentle Banner - only shown if past events pending ]   |
|  * Today      |  "Dentist Appointment (29 Dec) passed. Log as activity?" |
|    Timeline   |  [ Log Actual Impact ]   [ Dismiss ]                     |
|    Activities |                                                          |
|    Settings   |  DAILY CONTEXT:  [Illness: head cold ×]  [High stress ×] |
|               |                  [ + Add ]  [ Copy from yesterday ]      |
|               |                                                          |
|               |  +-----------------------------------------------------+ |
|               |  | TODAY'S LOG               | COMING UP (NEXT 7 DAYS) | |
|               |  | 09:15  Fatigue 4 (Morn)   | 01 Jan  Family lunch (4)| |
|               |  | 11:00  - Errands (3, 45m) | 03 Jan  Team offsite (—)| |
|               |  | 13:30  + Quiet rest (3)   |                         | |
|               |  | 15:40  Fatigue 6 (Aftn)   |                         | |
|               |  | (Edit / Delete inline)    |          [ + Add Event ]| |
|  [Light/Dark] |  +-----------------------------------------------------+ |
+--------------------------------------------------------------------------+
```

### 3.3 Patterns View (`/patterns`) — *Provisional Concept (Deferred to Post-MVP Phase 4)*
> **Deferred:** Exact chart layouts, day-level context annotations, crash thresholds, and lag matrix columns (including confounder filtering such as excluding illness days, crash %, and restorative recovery metrics) will be finalized before Phase 4 once real-world personal data is collected.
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
    Opt -->|"Yes"| Extras["Toggle Crash/PEM flare,\nadjust date/time-of-day, or add note"] --> Save
    Save --> Confirm["Calm toast confirmation with 1-click Undo +\nUpdates Today & Timeline caches"]
```
*(When logging retroactively for an earlier `entry_date`, the user picks the target date and `time_of_day` bucket; `recorded_at` is stored purely as an audit log of when the entry was logged, so Today and Timeline display the entry under `entry_date` with its `time_of_day` label rather than showing today's audit clock time.)*

### 4.2 Upcoming Event → Logged Activity Conversion Flow (Strictly Single-Day)
```mermaid
flowchart TD
    Add["User adds Single-Day Event\n(title, single event_date, kind, optional expected impact 1-5)"] --> Wait["Visible on Today (/today) & Timeline\nwhile event_date >= today"]
    Wait --> Pass["Event calendar date strictly passes\n(event_date < today, status still 'upcoming')"]
    Pass --> Prompt["Gentle conversion card appears\non Today (/today) & Events views"]
    Prompt --> Choice{"User action"}
    Choice -->|"Log as Activity"| Modal["Prefilled form:\nConfirm kind, set actual impact (1-5), duration, notes"]
    Modal --> Commit["POST /events/:id/convert\nCreates completed activity_log + marks event 'converted'"]
    Commit --> Patterns["Feeds into Today, Timeline &\n(Phase 4) Analytics"]
    Choice -->|"Happened, don't log"| DoneNoLog["Mark 'completed_without_log'"]
    Choice -->|"Cancelled"| Cancel["Mark 'cancelled'"]
```

### 4.3 Logging an Activity (Instant vs. Start & Finish Later)
1. On the default **Log** view (`/`), the user selects **Log Completed** or **Start** mode and **Draining** or **Restorative** polarity (defaults to Draining, one click switches to Restorative; impact labels adapt to **Drain 1–5** vs. **Recovery 1–5**).
2. The user either clicks a frequent/filtered chip from the **Activity Library** (instantly prefilling `kind`, plus `category`, `impact_level`, and `duration_minutes` when defined on the template) OR types a new custom name for a one-off entry.
3. **Path A — Instant Completed Log:** The user selects (or adjusts) the required `1–5` Drain/Recovery rating, optionally expands the collapsed `Date: Today` / category / duration / times / note controls (supporting retroactive logging), and clicks **Log Activity** (receiving a calm toast with 1-click **Undo**).
4. **Path B — Start Now, Finish Later:** The user switches to **Start** mode and clicks **Start Activity** (no impact rating required yet). If another activity is already in progress, a calm prompt asks the user to **Finish** or **Discard** the current activity before starting the new one. Otherwise, the activity is saved immediately as `in_progress` with an accurate `started_at` timestamp (and optional `category` snapshot) and appears in the calm **In-Progress** card at the top of `/` showing only `"Started HH:mm"` (or `"Started dd MMM, HH:mm"` if from an earlier day — never a ticking clock).
5. When ready to finish (whether right away or later after returning home), the user clicks **Finish Activity**, reviews or edits `started_at` and `ended_at` (which defaults to now and auto-calculates duration in minutes, with manual duration override also supported), selects the actual `1–5` Drain/Recovery rating (prefilled from the template's `default_impact` if set), optionally sets/adjusts `category` or adds notes, and saves. If an in-progress activity has been open unusually long (e.g., `> 6` hours or started on an earlier day), the Finish modal surfaces a calm cue (`"Started earlier — double-check end time"`) plus a 1-click `"Use typical duration"` shortcut when linked to a template with `default_duration_minutes` (setting `ended_at = started_at + default_duration_minutes`). If started by mistake or forgotten, clicking **Discard** removes the in-progress entry cleanly.
6. *(Optional convenience)* When typing a one-off activity, a subtle checkbox `"Also save to Activity Library"` lets the library grow organically without extra navigation. When adding templates directly in the Activity Library, `default_impact` is optional so unfamiliar activities can be saved without guessing their impact upfront.

### 4.4 Start Now → Finish Later Activity Flow
```mermaid
flowchart TD
    Pick["Select library template or\nenter ad-hoc activity + polarity"] --> Check{"Another activity\nalready in progress?"}
    Check -->|"Yes"| Resolve["Prompt user:\nFinish or Discard current activity first"]
    Check -->|"No"| Start["POST /activity-logs/start\nSaves status='in_progress' + exact started_at\n(no impact_level required yet)"]
    Start --> Active["Calm card on Log (/):\n'Started 14:20' (no ticking timer)\nPersists across browser reloads"]
    Active --> Action{"Later user action"}
    Action -->|"Finish Activity"| FinishForm["Finish form:\nended_at defaults to now (editable),\nstarted_at editable, duration auto-calculated,\nuser sets actual impact (1-5) + notes"]
    FinishForm --> Complete["POST /activity-logs/:id/finish\nMarks status='completed'"]
    Complete --> Analytics["Now appears in Today, Timeline &\nDay 0..+3 Lag Analysis"]
    Action -->|"Discard"| Delete["DELETE /activity-logs/:id\nRemoved cleanly; excluded from logs & analytics"]
```

### 4.5 Logging Daily Context (Non-Activity Factors & Copy from Yesterday)
1. On the default **Log** view (`/`), the **Daily Context** section sits neatly collapsed (`+ Add daily note / factor (e.g. illness, stress) ▾`) beneath the Fatigue and Activity cards so `/` stays calm and uncluttered.
2. Expanding it lets the user either:
   - Click a reusable factor chip from the **Daily Factors** library (e.g., `Illness`, `High stress`, `Migraine`) or type a one-off custom label (with a subtle `"Also save as reusable factor"` checkbox), optionally add free-text notes and/or adjust the date (`Date: Today` by default), and click **Save** (receiving a calm toast with 1-click **Undo** — no rating required), **or**
   - Click the lightweight **"Copy from yesterday"** button (shown only when the previous calendar day has daily context entries, previewing their labels, e.g. `"Copy from yesterday: Illness"`) to carry ongoing multi-day conditions forward cleanly without creating duplicates.
3. On **Today** (`/today`) and **Timeline** (`/timeline`), daily context entries render as calm day-level pills/items at the top of the day (rather than clock-time entries) with inline edit, delete, and add actions. Reusable factor labels are managed (create, edit, soft-archive, restore) in the **Daily Factors** tab on `/library`.

---

## 5. Empty States & Small-Sample Guardrails

- **New Database / First Week:** Trend charts and Trigger Analysis show calm, informative guidance (e.g., *"Log at least 3 days of fatigue check-ins to establish your rolling baseline"* and *"Activities appear in lag analysis after 2+ occurrences"*).
- **Low Sample Sizes (`n < 3`):** Trigger matrix rows with fewer than 3 occurrences display a subtle `"Low sample (n=2)"` badge so early coincidences are never mistaken for strong patterns.
- **Unlogged Days:** Trend charts connect or gap cleanly without plotting zero-values for missing days (a missing day is *unknown*, never `0` fatigue).
