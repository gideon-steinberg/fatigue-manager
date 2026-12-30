import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool } from 'pg';
import { createDbClient } from './client.js';

/**
 * Managed SQL views dropped (CASCADE) prior to executing Drizzle table migrations
 * so PostgreSQL never blocks ALTER TABLE changes on view dependencies, then immediately
 * recreated by views.sql along with fatigue_readonly SELECT grants (ADR-002).
 */
export const MANAGED_VIEWS: readonly string[] = [
  'v_activity_lag_window',
  'v_daily_activity_summary',
  'v_daily_with_crash_flags',
  'v_daily_context_summary',
  'v_daily_fatigue_summary',
  'v_unified_timeline',
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_FOLDER = path.join(__dirname, 'migrations');
const VIEWS_SQL_PATH = path.join(__dirname, 'views.sql');

export async function runMigrations(pool: Pool): Promise<void> {
  for (const viewName of MANAGED_VIEWS) {
    await pool.query(`DROP VIEW IF EXISTS "${viewName}" CASCADE;`);
  }

  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  const viewsSql = await fs.readFile(VIEWS_SQL_PATH, 'utf8');
  await pool.query(viewsSql);
}

const isDirectExecution =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const client = createDbClient();
  runMigrations(client.pool)
    .then(async () => {
      await client.close();
      process.stdout.write('Migrations and SQL views applied successfully.\n');
    })
    .catch(async (err: unknown) => {
      await client.close();
      process.stderr.write(`Migration failed: ${String(err)}\n`);
      process.exit(1);
    });
}
