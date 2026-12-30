import { Pool } from 'pg';

let sharedPool: Pool | null = null;

function getTestDatabaseUrl(): string {
  const url =
    process.env.DATABASE_URL ??
    'postgresql://fatigue_app:test_password@postgres:5432/fatigue_manager_test';
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to reset non-test database "${dbName}". E2E database name must end with "_test".`,
    );
  }
  return url;
}

export function getTestPool(): Pool {
  if (!sharedPool) {
    sharedPool = new Pool({ connectionString: getTestDatabaseUrl() });
  }
  return sharedPool;
}

const MUTABLE_TABLES = [
  'daily_context_entries',
  'daily_factor_templates',
  'activity_logs',
  'upcoming_events',
  'activity_templates',
  'fatigue_entries',
] as const;

export async function resetTestDb(): Promise<void> {
  const pool = getTestPool();
  const existing = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const existingSet = new Set(existing.rows.map((r) => r.tablename));

  const toTruncate = MUTABLE_TABLES.filter((table) => existingSet.has(table));
  if (toTruncate.length > 0) {
    const quoted = toTruncate.map((t) => `"${t}"`).join(', ');
    await pool.query(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE;`);
  }

  if (existingSet.has('user_settings')) {
    await pool.query(
      `INSERT INTO user_settings (id, theme) VALUES (1, 'light')
       ON CONFLICT (id) DO UPDATE SET theme = 'light';`,
    );
  }
}
