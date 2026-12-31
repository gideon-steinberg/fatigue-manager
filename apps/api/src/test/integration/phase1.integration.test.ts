import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import type {
  ActivityLog,
  ActivityLogMutationResponse,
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

describe('Phase 1 & Phase 1.5 (Stage 2 Hardened) Core Daily Logging API & PostgreSQL integration', () => {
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

  it('publishes all Phase 1 / 1.5 routes in OpenAPI 3.1 spec', async () => {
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
    expect(created.linkedActivities).toEqual([]);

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

  it('enforces activity_templates uniqueness per (lower(trim(name)), kind) across draining/restorative/neutral and archive/restore collisions', async () => {
    const t1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: {
        name: '  Grocery Shopping ',
        kind: 'draining',
        category: 'Errands',
        defaultDurationMinutes: 45,
      },
    });
    expect(t1Res.statusCode).toBe(201);
    const t1 = t1Res.json<ActivityTemplate>();
    expect(t1.name).toBe('Grocery Shopping');
    expect(t1.kind).toBe('draining');

    // Duplicate same kind + whitespace/case variant -> 409
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: { name: 'grocery shopping', kind: 'draining' },
    });
    expect(dupRes.statusCode).toBe(409);

    // Same name across restorative and neutral expected outcomes is allowed!
    const restorativeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: { name: 'Grocery Shopping', kind: 'restorative' },
    });
    expect(restorativeRes.statusCode).toBe(201);

    const neutralRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: { name: 'Grocery Shopping', kind: 'neutral', category: 'Routine' },
    });
    expect(neutralRes.statusCode).toBe(201);
    expect(neutralRes.json<ActivityTemplate>().kind).toBe('neutral');

    // Clear nullable fields on PATCH
    const clearRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-templates/${t1.id}`,
      payload: { category: null, defaultDurationMinutes: null },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json<ActivityTemplate>().category).toBeNull();
    expect(clearRes.json<ActivityTemplate>().defaultDurationMinutes).toBeNull();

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
      payload: { name: 'Grocery Shopping', kind: 'draining' },
    });
    expect(replacementRes.statusCode).toBe(201);

    const collideRestore = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-templates/${t1.id}/restore`,
    });
    expect(collideRestore.statusCode).toBe(409);
  });

  it('supports linked fatigue check-ins, back-to-back sharing, transactional rollback, Start/Finish/Discard, and deletion protection', async () => {
    // Initially no in-progress activity (200 OK with null)
    const emptyActive = await app.inject({
      method: 'GET',
      url: '/api/v1/activity-logs/in-progress',
    });
    expect(emptyActive.statusCode).toBe(200);
    expect(emptyActive.json()).toEqual({ activity: null });

    // Create a template
    const tmplRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: {
        name: 'Physio session',
        kind: 'draining',
        category: 'Physical',
        defaultDurationMinutes: 30,
      },
    });
    const tmpl = tmplRes.json<ActivityTemplate>();

    // Instant log without endFatigueCheckIn -> 400
    const missingEnd = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: { activityTemplateId: tmpl.id },
    });
    expect(missingEnd.statusCode).toBe(400);

    // Instant log with non-existent existing check-in -> 404 and rolls back inline start check-in!
    const missingExistingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityTemplateId: tmpl.id,
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
        endFatigueCheckIn: {
          mode: 'existing',
          fatigueEntryId: '99999999-9999-4999-8999-999999999999',
        },
      },
    });
    expect(missingExistingRes.statusCode).toBe(404);
    const checkInsAfterRollback = await app.inject({
      method: 'GET',
      url: '/api/v1/fatigue-entries',
    });
    expect(checkInsAfterRollback.json<{ items: FatigueEntry[] }>().items).toHaveLength(0);

    // Instant log overriding expected outcome clears activityTemplateId, creates both start & end inline check-ins
    const act1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityTemplateId: tmpl.id,
        kind: 'neutral',
        activityDate: '2026-12-30',
        startedAt: '2026-12-30T01:00:00.000Z',
        endedAt: '2026-12-30T01:40:00.000Z',
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 4, notes: 'Before physio' },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7, isCrashFlare: true, notes: 'After' },
      },
    });
    expect(act1Res.statusCode).toBe(201);
    const act1Payload = act1Res.json<ActivityLogMutationResponse>();
    expect(act1Payload.createdFatigueEntryIds).toHaveLength(2);
    const act1 = act1Payload.activity;
    expect(act1.activityTemplateId).toBeNull();
    expect(act1.kind).toBe('neutral');
    expect(act1.category).toBe('Physical');
    expect(act1.durationMinutes).toBe(40);
    expect(act1.startFatigueEntry?.fatigueLevel).toBe(4);
    expect(act1.endFatigueEntry?.fatigueLevel).toBe(7);
    expect(act1.endFatigueEntry?.isCrashFlare).toBe(true);
    expect(act1.startFatigueEntry?.entryDate).toBe('2026-12-30');
    expect(act1.endFatigueEntry?.entryDate).toBe('2026-12-30');

    // Back-to-back activity sharing: Activity 2 attaches Activity 1's ending check-in as its starting check-in
    // and creates only a brand-new ending check-in -> createdFatigueEntryIds MUST have length 1!
    const act2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityName: 'Quiet rest',
        kind: 'restorative',
        activityDate: '2026-12-30',
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: act1.endFatigueEntryId! },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      },
    });
    expect(act2Res.statusCode).toBe(201);
    const act2Payload = act2Res.json<ActivityLogMutationResponse>();
    expect(act2Payload.createdFatigueEntryIds).toEqual([act2Payload.activity.endFatigueEntryId]);
    expect(act2Payload.activity.startFatigueEntryId).toBe(act1.endFatigueEntryId);

    // GET /fatigue-entries hydrates linkedActivities (shared check-in shows both end on act1 and start on act2)
    const fatigueListRes = await app.inject({ method: 'GET', url: '/api/v1/fatigue-entries' });
    const allFatigue = fatigueListRes.json<{ items: FatigueEntry[] }>().items;
    const sharedCheckIn = allFatigue.find((f) => f.id === act1.endFatigueEntryId);
    expect(sharedCheckIn?.linkedActivities).toEqual(
      expect.arrayContaining([
        { activityLogId: act1.id, activityName: 'Physio session', role: 'end' },
        { activityLogId: act2Payload.activity.id, activityName: 'Quiet rest', role: 'start' },
      ]),
    );

    // Deleting a check-in linked as an ending check-in is blocked with 409 FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END
    const delEndBlocked = await app.inject({
      method: 'DELETE',
      url: `/api/v1/fatigue-entries/${act1.endFatigueEntryId}`,
    });
    expect(delEndBlocked.statusCode).toBe(409);
    expect(delEndBlocked.json<{ error: { code: string; message: string } }>().error.code).toBe(
      'FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END',
    );
    expect(delEndBlocked.json<{ error: { message: string } }>().error.message).toContain(
      'Physio session',
    );

    // Deleting a check-in linked ONLY as a starting check-in succeeds and unlinks start_fatigue_entry_id (ON DELETE SET NULL)
    const delStartOk = await app.inject({
      method: 'DELETE',
      url: `/api/v1/fatigue-entries/${act1.startFatigueEntryId}`,
    });
    expect(delStartOk.statusCode).toBe(204);

    const logsAfterStartDelete = await app.inject({ method: 'GET', url: '/api/v1/activity-logs' });
    const act1Reloaded = logsAfterStartDelete
      .json<{ items: ActivityLog[] }>()
      .items.find((l) => l.id === act1.id);
    expect(act1Reloaded?.startFatigueEntryId).toBeNull();
    expect(act1Reloaded?.startFatigueEntry).toBeNull();
    expect(act1Reloaded?.endFatigueEntry?.fatigueLevel).toBe(7);

    // PATCH completed log timestamps without durationMinutes -> auto-recalculates duration
    const recalcPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${act1.id}`,
      payload: { endedAt: '2026-12-30T02:15:00.000Z' },
    });
    expect(recalcPatch.statusCode).toBe(200);
    expect(recalcPatch.json<ActivityLog>().durationMinutes).toBe(75);

    // PATCH rejects clearing endFatigueCheckIn to null
    const clearEndAttempt = await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${act1.id}`,
      payload: { endFatigueCheckIn: null },
    });
    expect(clearEndAttempt.statusCode).toBe(400);

    // Start an in-progress activity with an inline starting check-in
    const start1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityTemplateId: tmpl.id,
        startedAt: '2026-12-30T02:00:00.000Z',
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      },
    });
    expect(start1Res.statusCode).toBe(201);
    const start1Payload = start1Res.json<ActivityLogMutationResponse>();
    expect(start1Payload.createdFatigueEntryIds).toHaveLength(1);
    const active1 = start1Payload.activity;
    expect(active1.status).toBe('in_progress');
    expect(active1.startFatigueEntry?.fatigueLevel).toBe(5);
    expect(active1.endFatigueEntryId).toBeNull();

    // Starting a second activity while one is active -> 409 ACTIVE_ACTIVITY_EXISTS AND does NOT create orphan check-in
    const countBeforeConflict = (
      await app.inject({ method: 'GET', url: '/api/v1/fatigue-entries' })
    ).json<{ items: FatigueEntry[] }>().items.length;

    const start2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityName: 'Reading',
        kind: 'neutral',
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 3 },
      },
    });
    expect(start2Res.statusCode).toBe(409);
    expect(start2Res.json<{ error: { code: string } }>().error.code).toBe('ACTIVE_ACTIVITY_EXISTS');

    const countAfterConflict = (
      await app.inject({ method: 'GET', url: '/api/v1/fatigue-entries' })
    ).json<{ items: FatigueEntry[] }>().items.length;
    expect(countAfterConflict).toBe(countBeforeConflict);

    // Finishing with the same check-in ID as startFatigueEntryId -> 400
    const finishSameIdRes = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-logs/${active1.id}/finish`,
      payload: {
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: active1.startFatigueEntryId! },
      },
    });
    expect(finishSameIdRes.statusCode).toBe(400);

    // Finish active1 with editable endedAt and mandatory ending check-in
    const finishRes = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-logs/${active1.id}/finish`,
      payload: {
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 8 },
        endedAt: '2026-12-30T02:50:00.000Z',
        notes: 'Felt tiring',
      },
    });
    expect(finishRes.statusCode).toBe(200);
    const finishPayload = finishRes.json<ActivityLogMutationResponse>();
    expect(finishPayload.createdFatigueEntryIds).toEqual([
      finishPayload.activity.endFatigueEntryId,
    ]);
    expect(finishPayload.activity.status).toBe('completed');
    expect(finishPayload.activity.startFatigueEntry?.fatigueLevel).toBe(5);
    expect(finishPayload.activity.endFatigueEntry?.fatigueLevel).toBe(8);
    expect(finishPayload.activity.durationMinutes).toBe(50);

    // Start & Discard -> removes in-progress activity cleanly while PRESERVING its starting check-in as standalone
    const startDiscardRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityName: 'Accidental start',
        kind: 'draining',
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 6, notes: 'Kept on discard' },
      },
    });
    const toDiscard = startDiscardRes.json<ActivityLogMutationResponse>().activity;
    const preservedStartId = toDiscard.startFatigueEntryId!;
    const discardRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/activity-logs/${toDiscard.id}`,
    });
    expect(discardRes.statusCode).toBe(204);

    const checkInsAfterDiscard = await app.inject({
      method: 'GET',
      url: '/api/v1/fatigue-entries',
    });
    const preservedCheckIn = checkInsAfterDiscard
      .json<{ items: FatigueEntry[] }>()
      .items.find((f) => f.id === preservedStartId);
    expect(preservedCheckIn?.notes).toBe('Kept on discard');
    expect(preservedCheckIn?.linkedActivities).toEqual([]);

    // Normal DELETE of completed activity preserves its linked ending check-in as standalone
    const act2EndId = act2Payload.activity.endFatigueEntryId!;
    const delAct2 = await app.inject({
      method: 'DELETE',
      url: `/api/v1/activity-logs/${act2Payload.activity.id}`,
    });
    expect(delAct2.statusCode).toBe(204);
    const checkInsAfterAct2Delete = await app.inject({
      method: 'GET',
      url: '/api/v1/fatigue-entries',
    });
    expect(
      checkInsAfterAct2Delete
        .json<{ items: FatigueEntry[] }>()
        .items.some((f) => f.id === act2EndId),
    ).toBe(true);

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

  it('enforces Stage 2 PostgreSQL constraints requiring end_fatigue_entry_id on completed rows and distinct start/end check-ins', async () => {
    // 1. Direct INSERT of a completed activity with end_fatigue_entry_id IS NULL must fail chk_activity_logs_status_fields (23514)
    await expect(
      dbClient.pool.query(
        `INSERT INTO activity_logs (status, activity_date, activity_name, kind, category, duration_minutes)
         VALUES ('completed', '2026-12-28', 'Legacy walk', 'draining', 'Physical', 25)`,
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_activity_logs_status_fields',
    });

    // Seed a valid check-in & completed activity via the API
    const checkInRes = await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: { fatigueLevel: 6, entryDate: '2026-12-28', timeOfDay: 'afternoon' },
    });
    const checkIn = checkInRes.json<FatigueEntry>();

    const actRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityName: 'Compliant walk',
        kind: 'neutral',
        activityDate: '2026-12-28',
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: checkIn.id },
      },
    });
    expect(actRes.statusCode).toBe(201);
    const actId = actRes.json<ActivityLogMutationResponse>().activity.id;

    // 2. Direct UPDATE clearing end_fatigue_entry_id on a completed row must fail chk_activity_logs_status_fields (23514)
    await expect(
      dbClient.pool.query(`UPDATE activity_logs SET end_fatigue_entry_id = NULL WHERE id = $1`, [
        actId,
      ]),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_activity_logs_status_fields',
    });

    // 3. Direct INSERT of an in_progress row with end_fatigue_entry_id IS NOT NULL must fail chk_activity_logs_status_fields (23514)
    await expect(
      dbClient.pool.query(
        `INSERT INTO activity_logs (status, activity_date, started_at, activity_name, kind, end_fatigue_entry_id)
         VALUES ('in_progress', '2026-12-28', now(), 'Invalid active', 'draining', $1)`,
        [checkIn.id],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_activity_logs_status_fields',
    });

    // 4. Direct INSERT with start_fatigue_entry_id = end_fatigue_entry_id must fail chk_activity_logs_distinct_fatigue_entries (23514)
    await expect(
      dbClient.pool.query(
        `INSERT INTO activity_logs (status, activity_date, activity_name, kind, start_fatigue_entry_id, end_fatigue_entry_id)
         VALUES ('completed', '2026-12-28', 'Duplicate check-in', 'neutral', $1, $1)`,
        [checkIn.id],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_activity_logs_distinct_fatigue_entries',
    });

    // 5. OpenAPI spec no longer advertises retired needsMigration query parameter on GET /api/v1/activity-logs
    const openApiRes = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    const spec = openApiRes.json<{
      paths: Record<string, { get?: { parameters?: Array<{ name: string }> } }>;
    }>();
    const activityListParams =
      spec.paths['/api/v1/activity-logs']?.get?.parameters?.map((p) => p.name) ?? [];
    expect(activityListParams).not.toContain('needsMigration');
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

    // Pre-log ad-hoc "illness" on target day 2026-12-30 -> copy deduplicates across templated vs ad-hoc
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

  it('grants fatigue_readonly SELECT on all tables including Phase 1.5 columns and rejects writes', async () => {
    const colCheck = await readonlyPool.query(
      `SELECT start_fatigue_entry_id, end_fatigue_entry_id FROM activity_logs LIMIT 1`,
    );
    expect(colCheck.rows).toBeDefined();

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
        `INSERT INTO activity_templates (name, kind) VALUES ('Should fail', 'neutral')`,
      ),
    ).rejects.toThrow(/permission denied/i);
  });
});
