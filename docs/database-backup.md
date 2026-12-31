# Fatigue Manager — Database Backup & Restore Guide

> **Authoritative Restore Path:** PostgreSQL `pg_dump` / `pg_restore` via `scripts/backup-db.ps1` and `scripts/restore-db.ps1` is the **sole supported backup and restore mechanism** for Fatigue Manager (NFR-7). Application-level JSON/CSV exports are strictly one-way for portability and ad-hoc AI analysis.

---

## 1. Where Your Data Lives

Your daily personal logs are stored in PostgreSQL 18 inside a persistent named Docker volume:

- **Compose stack:** `docker-compose.yml` (project `fatigue-manager`, `http://127.0.0.1:8080`)
- **Volume:** `fatigue_pgdata` mounted at `/var/lib/postgresql`
- **Database name:** `fatigue_manager` (configured via `.env`)

Normal container restarts and rebuilds (`docker compose up --build -d --wait`, `docker compose down`) preserve `fatigue_pgdata`. However, running `docker compose down -v`, resetting Docker Desktop storage, or migrating to a new PC will remove or leave behind the Docker volume—so regular backups copied off-machine protect your history.

> **Never run `docker compose down -v`** on the production stack (`docker-compose.yml`). All automated testing and previews run strictly against the isolated `docker-compose.test.yml` (`-p fatigue-e2e`) ephemeral `tmpfs` stack and never touch `fatigue_pgdata`.

---

## 2. Creating a Backup

Make sure the daily production stack is running (`docker compose up -d --wait`), then open PowerShell in the repository root (`c:\dev\Fatigue Manager`) and run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-db.ps1
```

### What `scripts/backup-db.ps1` Does
1. Reads `POSTGRES_DB` and `POSTGRES_USER` from `.env` (falling back to safe defaults).
2. Generates a New Zealand (`Pacific/Auckland`) timestamped filename, e.g.:
   `backups\fatigue_manager_20261231-083000.dump`
3. Executes `pg_dump -Fc -f /tmp/<file>.dump` **inside** the `postgres` container (custom compressed binary format).
4. Copies the binary archive out to `./backups/` using `docker compose cp` and deletes `/tmp/<file>.dump` inside the container.
5. Verifies the output file is non-empty.

> **Why not `docker compose exec postgres pg_dump -Fc > backup.dump`?**  
> Windows PowerShell 5.1 re-encodes redirected stdout (`>` / `Out-File`) as UTF-16 text, silently corrupting binary `.dump` archives. Always use `scripts/backup-db.ps1` (in-container `-f` + `docker compose cp`).

### Backup Storage, Retention & Off-Machine Copies
- **Local directory:** `./backups/` (git-ignored except `.gitkeep` so personal health data is never committed).
- **Custom output folder (optional):**
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup-db.ps1 -OutputDir "D:\Backups\FatigueManager"
  ```
- **Recommended off-machine habit:** Periodically copy your newest `.dump` file from `./backups/` to a cloud drive (OneDrive / Google Drive) or external USB drive, and keep at least the last few weekly snapshots.

---

## 3. Verifying a Backup File

Before relying on a backup—or after copying one to another drive—you can verify that PostgreSQL can read the archive table of contents cleanly without restoring it:

```powershell
docker compose cp "backups\fatigue_manager_20261231-083000.dump" postgres:/tmp/verify.dump
docker compose exec -T postgres pg_restore --list /tmp/verify.dump
docker compose exec -T postgres rm -f /tmp/verify.dump
```

A valid dump prints its archive header (`Archive created at ...`) and lists all tables, constraints, indexes, triggers, views (`v_unified_timeline`), and table data entries (`user_settings`, `fatigue_entries`, `activity_templates`, `activity_logs`, `daily_factor_templates`, `daily_context_entries`, `upcoming_events`) and exits with code `0`.

---

## 4. Restoring from a Backup

> **Warning:** Restoring replaces the current contents of your `fatigue_manager` database with the snapshot inside the selected `.dump` file. Run a fresh `scripts/backup-db.ps1` first if you want a safety copy of the current state.

Ensure the `postgres` container is running (`docker compose up -d --wait`), then run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -BackupFile "backups\fatigue_manager_20261231-083000.dump"
```

### What `scripts/restore-db.ps1` Automates
1. **Stops `api` (`docker compose stop api`)** so no active connection pools lock tables or interfere with schema replacement.
2. **Copies the `.dump` file into the `postgres` container** via `docker compose cp`.
3. **Runs `pg_restore --clean --if-exists --no-owner`** against `fatigue_manager` as `fatigue_app`.
4. **Reapplies `fatigue_readonly` `SELECT` grants** across `public` tables and sequences so ad-hoc read-only SQL queries continue working immediately.
5. **Verifies `fatigue_readonly` access and prints row counts** across all 7 core tables (`user_settings`, `fatigue_entries`, `activity_templates`, `activity_logs`, `daily_factor_templates`, `daily_context_entries`, `upcoming_events`) and `v_unified_timeline`.
6. **Cleans up the temporary container file and restarts `api`** (`docker compose start api`), which runs the idempotent startup migration/`views.sql` check and reconnects cleanly.

After the script finishes:
1. Verify `http://127.0.0.1:8080/api/v1/health` returns `{"status":"ok","db":"connected"}`.
2. Press **`F5`** in Google Chrome to reload the restored data.

---

## 5. Fresh-Machine / Disaster-Recovery Restore

If you move to a new machine or recreate an empty `fatigue_pgdata` volume:

1. Clone the repository and create `.env` (`Copy-Item .env.example .env`).
2. Copy your off-machine `.dump` file into `./backups/`.
3. Start the stack once so PostgreSQL initializes the database, `Pacific/Auckland` timezone, and `fatigue_readonly` role:
   ```powershell
   docker compose up --build -d --wait
   ```
4. Run the restore script against your `.dump` file:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-db.ps1 -BackupFile "backups\fatigue_manager_<timestamp>.dump"
   ```
5. Open `http://127.0.0.1:8080` in desktop Google Chrome and verify your restored entries on **Today** (`/today`) and **Activities & Events** (`/library`).
