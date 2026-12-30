import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { buildApp } from '../../app.js';
import { createDbClient, resolveDatabaseUrl, type DbClient } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { fatigueEntries, userSettings } from '../../db/schema.js';

function assertTestDatabaseUrl(connectionString: string): URL {
  const parsed = new URL(connectionString);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests against non-test database "${dbName}". Database name must end with "_test".`,
    );
  }
  return parsed;
}

function buildReadonlyUrl(appUrl: URL): string {
  const readonlyUrl = new URL(appUrl.toString());
  readonlyUrl.username = process.env.POSTGRES_READONLY_USER ?? 'fatigue_readonly';
  readonlyUrl.password = process.env.POSTGRES_READONLY_PASSWORD ?? 'local_readonly_password';
  return readonlyUrl.toString();
}

describe('Phase 0 API & PostgreSQL integration', () => {
  let dbClient: DbClient;
  let readonlyPool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    const dbUrl = resolveDatabaseUrl();
    const parsedUrl = assertTestDatabaseUrl(dbUrl);

    dbClient = createDbClient(dbUrl);
    await runMigrations(dbClient.pool);
    readonlyPool = new Pool({ connectionString: buildReadonlyUrl(parsedUrl) });
    app = await buildApp({ dbClient });
    await app.ready();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (readonlyPool) {
      await readonlyPool.end();
    }
    if (dbClient) {
      await dbClient.close();
    }
  });

  it('runs startup migrations and views.sql idempotently', async () => {
    await expect(runMigrations(dbClient.pool)).resolves.toBeUndefined();
  });

  it('configures PostgreSQL session timezone to Pacific/Auckland', async () => {
    const result = await dbClient.pool.query<{ TimeZone: string }>('SHOW timezone');
    expect(result.rows[0]?.TimeZone).toBe('Pacific/Auckland');
  });

  it('serves GET /api/v1/health with DB connected', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'connected' });
  });

  it('serves valid OpenAPI 3.1 JSON at GET /api/v1/openapi.json', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(res.statusCode).toBe(200);
    const spec = res.json<{ openapi: string; paths: Record<string, unknown> }>();
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/health']).toBeDefined();
  });

  it('returns standard error envelope for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/nonexistent' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/v1/nonexistent not found',
      },
    });
  });

  it('enforces user_settings singleton and set_updated_at() trigger', async () => {
    const [initial] = await dbClient.db.select().from(userSettings).where(eq(userSettings.id, 1));
    expect(initial).toBeDefined();
    expect(initial?.theme).toBe('light');

    // Singleton constraint rejects id = 2
    await expect(
      dbClient.pool.query(`INSERT INTO user_settings (id, theme) VALUES (2, 'dark')`),
    ).rejects.toThrow();

    // Advance clock slightly and verify BEFORE UPDATE trigger updates updated_at
    const beforeUpdate = initial!.updatedAt.getTime();
    await new Promise((resolve) => setTimeout(resolve, 25));

    const [updated] = await dbClient.db
      .update(userSettings)
      .set({ theme: 'dark' })
      .where(eq(userSettings.id, 1))
      .returning();

    expect(updated?.theme).toBe('dark');
    expect(updated!.updatedAt.getTime()).toBeGreaterThan(beforeUpdate);

    // Restore light theme
    await dbClient.db.update(userSettings).set({ theme: 'light' }).where(eq(userSettings.id, 1));
  });

  it('stores fatigue_entries DATE as string and enforces fatigue_level 1-10 check constraint', async () => {
    const [inserted] = await dbClient.db
      .insert(fatigueEntries)
      .values({
        entryDate: '2026-12-30',
        timeOfDay: 'afternoon',
        fatigueLevel: 6,
        isCrashFlare: false,
        notes: 'Phase 0 integration check',
      })
      .returning();

    expect(typeof inserted?.entryDate).toBe('string');
    expect(inserted?.entryDate).toBe('2026-12-30');

    await expect(
      dbClient.pool.query(
        `INSERT INTO fatigue_entries (entry_date, time_of_day, fatigue_level) VALUES ('2026-12-30', 'morning', 11)`,
      ),
    ).rejects.toThrow();

    await expect(
      dbClient.pool.query(
        `INSERT INTO fatigue_entries (entry_date, time_of_day, fatigue_level) VALUES ('2026-12-30', 'morning', 0)`,
      ),
    ).rejects.toThrow();

    if (inserted) {
      await dbClient.db.delete(fatigueEntries).where(eq(fatigueEntries.id, inserted.id));
    }
  });

  it('allows fatigue_readonly SELECT queries and rejects writes', async () => {
    const selectRes = await readonlyPool.query<{ id: number; theme: string }>(
      'SELECT id, theme FROM user_settings',
    );
    expect(selectRes.rows.length).toBe(1);
    expect(selectRes.rows[0]?.id).toBe(1);

    await expect(
      readonlyPool.query(
        `INSERT INTO fatigue_entries (entry_date, time_of_day, fatigue_level) VALUES ('2026-12-30', 'morning', 5)`,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      readonlyPool.query(`UPDATE user_settings SET theme = 'dark' WHERE id = 1`),
    ).rejects.toThrow(/permission denied/i);
  });
});
