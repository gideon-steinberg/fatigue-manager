import { Pool } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';

export type AppDatabase = NodePgDatabase<typeof schema>;

export interface DbClient {
  pool: Pool;
  db: AppDatabase;
  close: () => Promise<void>;
}

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  if (env.DATABASE_URL && env.DATABASE_URL.trim().length > 0) {
    return env.DATABASE_URL;
  }

  const host = env.POSTGRES_HOST ?? 'postgres';
  const port = env.POSTGRES_PORT ?? '5432';
  const user = env.POSTGRES_USER ?? 'fatigue_app';
  const password = env.POSTGRES_PASSWORD ?? 'local_dev_password_change_if_desired';
  const database = env.POSTGRES_DB ?? 'fatigue_manager';

  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
}

export function createDbClient(connectionString: string = resolveDatabaseUrl()): DbClient {
  const pool = new Pool({ connectionString });
  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    close: async () => {
      await pool.end();
    },
  };
}
