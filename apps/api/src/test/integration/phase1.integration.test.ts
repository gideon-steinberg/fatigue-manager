import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import type {
  ActivityLog,
  ActivityTemplate,
  CopyDailyContextResponse,
  DailyContextEntry,
  DailyFactorTemplate,
  FatigueEntry,
} from '@fatigue/shared';
import { buildApp } from '../../app.js';
import { createDbClient, resolveDatabaseUrl, type DbClient } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';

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

describe('Phase 1 Core Daily Logging API & PostgreSQL integration', () => {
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

  beforeEach(async () => {
    await dbClient.pool.query(
      `TRUNCATE TABLE daily_context_entries, daily_factor_templates, activity_logs, activity_templates, fatigue_entries RESTART IDENTITY CASCADE;`,
    );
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

  it('publishes all Phase 1 routes in OpenAPI 3.1 spec', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(res.statusCode).toBe(200);
    const spec = res.json<{ openapi: string; paths: Record<string, unknown> }>();
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/fatigue-entries']).toBeDefined();
    expect(spec.paths['/api/v1/activity-templates']).toBeDefined();
    expect(spec.paths['/api/v1/activity-logs']).toBeDefined();
    expect(spec.paths['/api/v1/activity-logs/in-progress']).toBeDefined();
    expect(spec.paths['/api/v1/activity-logs/start']).toBeDefined();
    expect(spec.paths['/api/v1/daily-factor-templates']).toBeDefined();
    expect(spec.paths['/api/v1/daily-context']).toBeDefined();
    expect(spec.paths['/api/v1/daily-context/copy-from-previous-day']).toBeDefined();
  });

  it('supports full fatigue check-in CRUD, retroactive entryDate, and preserved recordedAt audit timestamp', async () => {
    // Create retroactive entry
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: {
        fatigueLevel: 8,
        entryDate: '2026-12-20',
        timeOfDay: 'morning',
        isCrashFlare: true,
        notes: 'Heavy morning crash',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json<FatigueEntry>();
    expect(created.entryDate).toBe('2026-12-20');
    expect(created.timeOfDay).toBe('morning');
    expect(created.fatigueLevel).toBe(8);
    expect(created.isCrashFlare).toBe(true);
    expect(created.notes).toBe('Heavy morning crash');

    // Create a second non-crash entry
    const create2 = await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: { fatigueLevel: 3, entryDate: '2026-12-21', timeOfDay: 'evening' },
    });
    expect(create2.statusCode).toBe(201);

    // Filter with crashOnly=true
    const crashOnlyRes = await app.inject({
      method: 'GET',
      url: '/api/v1/fatigue-entries?crashOnly=true',
    });
    expect(crashOnlyRes.statusCode).toBe(200);
    expect(crashOnlyRes.json<{ items: FatigueEntry[] }>().items).toHaveLength(1);

    // PATCH entryDate and fatigueLevel -> recordedAt audit timestamp MUST remain unchanged
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/fatigue-entries/${created.id}`,
      payload: { entryDate: '2026-12-19', fatigueLevel: 9, notes: '  Updated  ' },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = patchRes.json<FatigueEntry>();
    expect(patched.entryDate).toBe('2026-12-19');
    expect(patched.fatigueLevel).toBe(9);
    expect(patched.notes).toBe('Updated');
    expect(patched.recordedAt).toBe(created.recordedAt);

    // DELETE
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/fatigue-entries/${created.id}`,
    });
    expect(delRes.statusCode).toBe(204);

    // Deleting again returns 404
    const delAgain = await app.inject({
      method: 'DELETE',
      url: `/api/v1/fatigue-entries/${created.id}`,
    });
    expect(delAgain.statusCode).toBe(404);
  });

  it('enforces activity_templates uniqueness per (lower(trim(name)), kind), archive/restore collisions, and nullable clearing', async () => {
    const t1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: {
        name: '  Grocery Shopping ',
        kind: 'draining',
        defaultImpact: 3,
        category: 'Errands',
        defaultDurationMinutes: 45,
      },
    });
    expect(t1Res.statusCode).toBe(201);
    const t1 = t1Res.json<ActivityTemplate>();
    expect(t1.name).toBe('Grocery Shopping');
    expect(t1.defaultImpact).toBe(3);

    // Duplicate same kind + whitespace/case variant -> 409
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: { name: 'grocery shopping', kind: 'draining' },
    });
    expect(dupRes.statusCode).toBe(409);

    // Same name across opposite polarity is allowed!
    const oppositeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: { name: 'Grocery Shopping', kind: 'restorative', defaultImpact: null },
    });
    expect(oppositeRes.statusCode).toBe(201);
    expect(oppositeRes.json<ActivityTemplate>().defaultImpact).toBeNull();

    // Clear nullable fields on PATCH
    const clearRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-templates/${t1.id}`,
      payload: { defaultImpact: null, category: null, defaultDurationMinutes: null },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json<ActivityTemplate>().defaultImpact).toBeNull();
    expect(clearRes.json<ActivityTemplate>().category).toBeNull();

    // Archive t1, create new active with same name+kind, then restoring t1 must return 409
    const archiveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-templates/${t1.id}/archive`,
    });
    expect(archiveRes.statusCode).toBe(200);
    expect(archiveRes.json<ActivityTemplate>().archivedAt).not.toBeNull();

    const replacementRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: { name: 'Grocery Shopping', kind: 'draining', defaultImpact: 4 },
    });
    expect(replacementRes.statusCode).toBe(201);

    const collideRestore = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-templates/${t1.id}/restore`,
    });
    expect(collideRestore.statusCode).toBe(409);
  });

  it('supports instant activity logging, polarity-override clearing, Start/Finish/Discard, single-active constraint, and PATCH duration recalc', async () => {
    // Initially no in-progress activity (200 OK with null)
    const emptyActive = await app.inject({
      method: 'GET',
      url: '/api/v1/activity-logs/in-progress',
    });
    expect(emptyActive.statusCode).toBe(200);
    expect(emptyActive.json()).toEqual({ activity: null });

    // Create a template without defaultImpact
    const tmplRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: {
        name: 'Physio session',
        kind: 'draining',
        defaultImpact: null,
        category: 'Physical',
        defaultDurationMinutes: 30,
      },
    });
    const tmpl = tmplRes.json<ActivityTemplate>();

    // Instant log without impactLevel when template has no defaultImpact -> 400
    const missingImpact = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: { activityTemplateId: tmpl.id },
    });
    expect(missingImpact.statusCode).toBe(400);

    // Instant log overriding polarity clears activityTemplateId
    const flippedKindRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityTemplateId: tmpl.id,
        kind: 'restorative',
        impactLevel: 4,
        startedAt: '2026-12-30T01:00:00.000Z',
        endedAt: '2026-12-30T01:40:00.000Z',
      },
    });
    expect(flippedKindRes.statusCode).toBe(201);
    const flipped = flippedKindRes.json<ActivityLog>();
    expect(flipped.activityTemplateId).toBeNull();
    expect(flipped.kind).toBe('restorative');
    expect(flipped.category).toBe('Physical');
    expect(flipped.durationMinutes).toBe(40);
    expect(flipped.activityDate).toBe('2026-12-30');
    expect(flipped.timeOfDay).toBe('afternoon');

    // PATCH completed log timestamps without durationMinutes -> auto-recalculates duration
    const recalcPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${flipped.id}`,
      payload: { endedAt: '2026-12-30T02:15:00.000Z' },
    });
    expect(recalcPatch.statusCode).toBe(200);
    expect(recalcPatch.json<ActivityLog>().durationMinutes).toBe(75);

    // Start an in-progress activity
    const start1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityTemplateId: tmpl.id,
        startedAt: '2026-12-30T02:00:00.000Z',
      },
    });
    expect(start1Res.statusCode).toBe(201);
    const active1 = start1Res.json<ActivityLog>();
    expect(active1.status).toBe('in_progress');
    expect(active1.impactLevel).toBeNull();
    expect(active1.category).toBe('Physical');

    // Starting a second activity while one is active -> 409 ACTIVE_ACTIVITY_EXISTS
    const start2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: { activityName: 'Reading', kind: 'restorative' },
    });
    expect(start2Res.statusCode).toBe(409);
    expect(start2Res.json<{ error: { code: string } }>().error.code).toBe('ACTIVE_ACTIVITY_EXISTS');

    // GET /activity-logs defaults to completed -> excludes in_progress
    const defaultList = await app.inject({ method: 'GET', url: '/api/v1/activity-logs' });
    expect(defaultList.json<{ items: ActivityLog[] }>().items.map((l) => l.id)).not.toContain(
      active1.id,
    );

    // Finish active1 with editable endedAt and impactLevel
    const finishRes = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-logs/${active1.id}/finish`,
      payload: {
        impactLevel: 4,
        endedAt: '2026-12-30T02:50:00.000Z',
        notes: 'Felt tiring',
      },
    });
    expect(finishRes.statusCode).toBe(200);
    const finished = finishRes.json<ActivityLog>();
    expect(finished.status).toBe('completed');
    expect(finished.impactLevel).toBe(4);
    expect(finished.durationMinutes).toBe(50);

    // Start & discard cleanly
    const startDiscard = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: { activityName: 'Accidental start', kind: 'draining' },
    });
    const toDiscard = startDiscard.json<ActivityLog>();
    const discardRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/activity-logs/${toDiscard.id}`,
    });
    expect(discardRes.statusCode).toBe(204);

    const activeAfterDiscard = await app.inject({
      method: 'GET',
      url: '/api/v1/activity-logs/in-progress',
    });
    expect(activeAfterDiscard.json()).toEqual({ activity: null });

    // Editing/archiving template never mutates historical activity_logs snapshots
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-templates/${tmpl.id}`,
      payload: { name: 'Renamed Physio', category: 'Medical' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/activity-templates/${tmpl.id}/archive`,
    });
    const logsAfterRename = await app.inject({ method: 'GET', url: '/api/v1/activity-logs' });
    const snapshot = logsAfterRename
      .json<{ items: ActivityLog[] }>()
      .items.find((l) => l.id === active1.id);
    expect(snapshot?.activityName).toBe('Physio session');
    expect(snapshot?.category).toBe('Physical');
  });

  it('supports daily factor templates, single-day context entries, and idempotent copy-from-previous-day deduplication', async () => {
    const f1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/daily-factor-templates',
      payload: { name: 'Illness', category: 'Health' },
    });
    expect(f1Res.statusCode).toBe(201);
    const f1 = f1Res.json<DailyFactorTemplate>();

    // Active duplicate returns 409
    const dupFactor = await app.inject({
      method: 'POST',
      url: '/api/v1/daily-factor-templates',
      payload: { name: '  illness  ' },
    });
    expect(dupFactor.statusCode).toBe(409);

    // Log yesterday: 1 templated ("Illness") + 1 ad-hoc ("High stress")
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: { entryDate: '2026-12-29', factorTemplateId: f1.id, notes: 'Head cold' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: { entryDate: '2026-12-29', label: 'High stress', notes: 'Deadline week' },
    });

    // Pre-log ad-hoc "illness" on target day 2026-12-30 -> copy should deduplicate across templated vs ad-hoc by lower(trim(label))!
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: { entryDate: '2026-12-30', label: 'illness' },
    });

    const copy1 = await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context/copy-from-previous-day',
      payload: { targetDate: '2026-12-30' },
    });
    expect(copy1.statusCode).toBe(200);
    const copy1Data = copy1.json<CopyDailyContextResponse>();
    expect(copy1Data.copied).toHaveLength(1);
    expect(copy1Data.copied[0]?.label).toBe('High stress');
    expect(copy1Data.skippedCount).toBe(1);

    // Repeating copy is completely idempotent (0 copied, 2 skipped)
    const copy2 = await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context/copy-from-previous-day',
      payload: { targetDate: '2026-12-30' },
    });
    const copy2Data = copy2.json<CopyDailyContextResponse>();
    expect(copy2Data.copied).toHaveLength(0);
    expect(copy2Data.skippedCount).toBe(2);

    // Edit & delete a context entry
    const entryId = copy1Data.copied[0]!.id;
    const patchCtx = await app.inject({
      method: 'PATCH',
      url: `/api/v1/daily-context/${entryId}`,
      payload: { notes: 'Still stressful' },
    });
    expect(patchCtx.statusCode).toBe(200);
    expect(patchCtx.json<DailyContextEntry>().notes).toBe('Still stressful');

    const delCtx = await app.inject({
      method: 'DELETE',
      url: `/api/v1/daily-context/${entryId}`,
    });
    expect(delCtx.statusCode).toBe(204);
  });

  it('grants fatigue_readonly SELECT on all Phase 1 tables and rejects writes', async () => {
    for (const table of [
      'activity_templates',
      'activity_logs',
      'daily_factor_templates',
      'daily_context_entries',
    ]) {
      const sel = await readonlyPool.query(`SELECT count(*) FROM "${table}"`);
      expect(sel.rows).toHaveLength(1);
    }

    await expect(
      readonlyPool.query(`INSERT INTO daily_factor_templates (name) VALUES ('Should fail')`),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      readonlyPool.query(
        `INSERT INTO activity_templates (name, kind) VALUES ('Should fail', 'draining')`,
      ),
    ).rejects.toThrow(/permission denied/i);
  });
});
