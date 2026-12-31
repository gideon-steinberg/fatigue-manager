# Fatigue Manager — Daily Production Usage Guide

A plain-language guide to starting, using, updating, and protecting your daily **Fatigue Manager** application on Windows.

> **Current App Status (Phase 1.6 Complete — Retroactive Activity Ergonomics & Chronological Data Checker):** Daily fatigue check-ins (2-click with Undo and retroactive dating), expected-outcome Activity Library (`Draining`, `Restorative`, and `Neutral`) and strictly single-day activity logging linked directly to optional starting and mandatory ending `1–10` fatigue check-ins (auto-calculated duration from start/end times with `"Times are an estimate"` support), calm Start/Finish/Discard tracking, the top-level **Data Check** (`/data-check`) chronological integrity checker with inline editing, reusable Daily Factors & single-day Daily Context (with "Copy from yesterday"), the review-only **Today** screen, and verified database backups/restores are implemented. Upcoming events (Phase 2), unified timeline & JSON/CSV exports (Phase 3), printable A4 weekly PDF export (Phase 4), pattern analytics (Phase 5), and post-implementation test audit & code review (Phases 6–7) roll out next. See [Database Backup & Restore Guide](database-backup.md) for full backup/restore procedures.

---

## Quick Cheat Sheet

Open **PowerShell** in the project folder (`c:\dev\Fatigue Manager`) to run any of these commands:

| Goal | Command |
|---|---|
| **Start the app** (first time or after updates) | `docker compose up --build -d --wait` |
| **Start the app** (no code changes) | `docker compose up -d --wait` |
| **Open in Google Chrome** | Go to `http://127.0.0.1:8080` |
| **Check if everything is running** | `docker compose ps` |
| **Back up your personal database** | `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-db.ps1` |
| **Stop the app** *(keeps all your data)* | `docker compose down` |

> **Important Safety Rule:** **Never** run `docker compose down -v` on the daily app. Adding `-v` permanently deletes the `fatigue_pgdata` database volume containing all of your personal logs.

---

## 1. What You Need Before Starting

1. **Docker Desktop for Windows** installed and running (check the whale icon in your Windows system tray).
2. **Desktop Google Chrome** (Fatigue Manager is built specifically for desktop Chrome).
3. **A local `.env` file** in the repository root (`c:\dev\Fatigue Manager\.env`).
   - If `.env` does not exist yet, create it from the template:
     ```powershell
     Copy-Item .env.example .env
     ```
   - The default values work out of the box—there is no need to edit `.env` unless you want to change the local port (`WEB_PORT`, default `8080`) or database password.
   - Timezone (`Pacific/Auckland`) and locale (`en-NZ`) are fixed to New Zealand and handle NZST/NZDT daylight saving changes automatically.

---

## 2. Starting and Opening the Daily App

### First-Time Start (or After an Update)
From the project root in PowerShell:

```powershell
docker compose up --build -d --wait
```

What this does:
- Builds the latest **Web UI** (`web`) and **Backend API** (`api`) containers.
- Starts **PostgreSQL 18** (`postgres`) backed by your persistent `fatigue_pgdata` volume.
- Automatically applies any pending database migrations and refreshes SQL views.
- Waits (`--wait`) until all three containers report **healthy**, then returns control to your terminal while the app runs quietly in the background (`-d`).

### Open the App
Open **Google Chrome** and navigate to:

- **App UI:** `http://127.0.0.1:8080` (you can bookmark this)

There is **no login screen or password prompt**—the app is bound strictly to `127.0.0.1` so it is only reachable from your own computer.

### Does It Stay Running After a Reboot?
Yes. All three production containers use `restart: unless-stopped`. Once you have started the app:
- Restarting Windows (or Docker Desktop) will bring Fatigue Manager back up automatically.
- If you explicitly stop it with `docker compose down` or `docker compose stop`, it stays stopped until you start it again.

---

## 3. Stopping the App Safely

When you want to shut down the containers temporarily (for example, to free memory):

```powershell
docker compose down
```

- Your database lives inside the named Docker volume `fatigue_pgdata`, so `docker compose down` **keeps 100% of your data intact**.
- To start it back up later without rebuilding:
  ```powershell
  docker compose up -d --wait
  ```

> **Never run `docker compose down -v`** on the production stack—the `-v` flag wipes `fatigue_pgdata` and erases all saved logs.

---

## 4. Updating the App After Code Changes

Whenever new features, UI improvements, or bug fixes are added to the repository:

1. Rebuild and restart the daily containers:
   ```powershell
   docker compose up --build -d --wait
   ```
2. Switch to your Fatigue Manager tab in Chrome and press **`F5`** to refresh.

Your existing personal data in `fatigue_pgdata` is preserved across rebuilds, database migrations run automatically when the API starts, and Nginx disables HTML caching so Chrome loads the fresh UI immediately.

---

## 5. Checking System Health & Viewing Logs

### Quick Health Check
You can verify the app and database are healthy in any of three ways:
1. **In the UI:** Click **Settings & Data** in the left sidebar (`http://127.0.0.1:8080/settings`) and confirm **API & Database status** says `ok (connected)`.
2. **In the browser:** Visit `http://127.0.0.1:8080/api/v1/health` — it should return `{"status":"ok","db":"connected"}`.
3. **In PowerShell:** Run `docker compose ps` — all three services (`postgres`, `api`, `web`) should show status `Up ... (healthy)`.

### Viewing Container Logs
If something behaves unexpectedly, inspect recent logs from PowerShell:

```powershell
# Last 50 lines across all containers
docker compose logs --tail 50

# Follow live API logs (press Ctrl+C to exit)
docker compose logs -f api
```

### Local API Documentation
If you ever want to browse the REST API endpoints directly, Swagger UI is available locally at:
- `http://127.0.0.1:8080/api/docs`
- Machine-readable OpenAPI 3.1 spec: `http://127.0.0.1:8080/api/v1/openapi.json`

---

## 6. Backing Up and Restoring Your Data

Because your personal fatigue history is stored inside Docker (`fatigue_pgdata`), making regular backups—and occasionally copying them off your PC—is the best way to protect against accidental deletion or hardware failure.

### Creating a Backup
Make sure the daily stack is running, then run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-db.ps1
```

- Backups are saved to the local `backups/` folder with a New Zealand timestamp, for example:
  `backups\fatigue_manager_20261231-071500.dump`
- Backup `.dump` files are ignored by Git so your personal health data is never accidentally committed.
- **Tip:** Periodically copy your latest `.dump` file from `backups/` to cloud storage (such as OneDrive or Google Drive) or an external drive for off-machine safety.
- **Why use the script?** On Windows PowerShell, redirecting `pg_dump` output with `>` corrupts binary dump files. `scripts/backup-db.ps1` runs `pg_dump` inside the container and copies the binary file cleanly with `docker compose cp`.

### Restoring from a Backup
> **Heads up:** Restoring replaces the current contents of your daily database with the snapshot inside the `.dump` file. Consider running a fresh backup first if you aren't sure.

Make sure the `postgres` container is running (`docker compose up -d --wait`), then pass the backup file path to `scripts/restore-db.ps1`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -BackupFile "backups\fatigue_manager_20261231-071500.dump"
```

The restore script handles all safety steps automatically:
1. Stops the `api` container so no active connections interfere with the restore.
2. Copies the `.dump` file into the `postgres` container and runs `pg_restore --clean --if-exists --no-owner`.
3. Reapplies `fatigue_readonly` read-only permissions and verifies table row counts.
4. Removes the temporary file and starts the `api` container back up.

After it finishes, refresh Chrome (`F5`) to see your restored data.

---

## 7. Running Safe Read-Only SQL Queries (Ad-Hoc Analysis)

Fatigue Manager includes a dedicated `fatigue_readonly` PostgreSQL user that can **only read** (`SELECT`) data and cannot insert, update, or delete anything. Both you and Google Antigravity can use this helper script to inspect your data safely:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/query-readonly.ps1 -Query "SELECT * FROM user_settings;"
```

*(As Phases 1–5 tables and views populate with logs, you can query `fatigue_entries`, `activity_logs`, `daily_context_entries`, `upcoming_events`, and `v_unified_timeline` the same way.)*

---

## 8. Daily App vs. Test / Preview Stack

Fatigue Manager uses **two completely separate Docker Compose stacks** so automated tests and previews never touch your personal logs:

| Stack | Compose File | URL | Database | When It's Used |
|---|---|---|---|---|
| **Daily Production App** | `docker-compose.yml` (`fatigue-manager`) | `http://127.0.0.1:8080` | Persistent `fatigue_pgdata` volume | Your everyday personal logging |
| **Isolated Test & Preview** | `docker-compose.test.yml` (`-p fatigue-e2e`) | `http://127.0.0.1:8081` | Temporary in-memory `tmpfs` DB (wiped on exit) | Automated integration/E2E tests and WIP previews |

You can safely run tests (`pnpm test:integration`, `pnpm test:e2e`) while your daily app stays untouched on port `8080`.

---

## 9. Troubleshooting

### "error during connect" / Docker pipe not found
Docker Desktop isn't running yet. Launch **Docker Desktop**, wait until the bottom-left status says **Engine running**, and re-run `docker compose up -d --wait`.

### Port `8080` is already in use
Another local app is using port `8080`.
1. Open `.env` and change `WEB_PORT=8080` to another free port (for example, `WEB_PORT=8090`).
2. Run `docker compose up -d --wait`.
3. Open `http://127.0.0.1:8090` in Chrome.

### Chrome says the page can't be reached, or Settings shows `Unavailable`
1. Check container status: `docker compose ps`
2. If any container is unhealthy or restarting, inspect its logs:
   ```powershell
   docker compose logs --tail 50 api postgres web
   ```
3. Restart cleanly:
   ```powershell
   docker compose up -d --wait
   ```

### PowerShell says running scripts is disabled on this system
Always invoke the `.ps1` helper scripts with the bypass flags shown in this guide:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-db.ps1
```

### The UI still looks old after an update
1. Confirm `docker compose up --build -d --wait` completed without errors.
2. Press `F5` (or `Ctrl+Shift+R` for a hard reload) in Chrome.
