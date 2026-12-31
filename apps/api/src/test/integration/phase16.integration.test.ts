import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import {
  nzDateAndTimeToIso,
  type ActivityLog,
  type ActivityLogMutationResponse,
  type ActivityTemplate,
  type ChronologyCheckResponse,
  type FatigueEntry,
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

describe('Phase 1.6 Retroactive Activity Ergonomics & Chronological Data Checker integration', () => {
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

  it('publishes /api/v1/data-checks/chronology in OpenAPI and enforces migration 0004 DB constraint & readonly grants', async () => {
    const openApiRes = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(openApiRes.statusCode).toBe(200);
    const spec = openApiRes.json<{ paths: Record<string, unknown> }>();
    expect(spec.paths['/api/v1/data-checks/chronology']).toBeDefined();

    // Seed a valid check-in to satisfy end_fatigue_entry_id NOT NULL
    const checkInRes = await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: { fatigueLevel: 5, entryDate: '2026-12-28', timeOfDay: 'morning' },
    });
    const checkIn = checkInRes.json<FatigueEntry>();

    // Direct INSERT with times_are_estimated = true and started_at IS NULL must fail chk_activity_logs_estimated_times (23514)
    await expect(
      dbClient.pool.query(
        `INSERT INTO activity_logs (status, activity_date, activity_name, kind, end_fatigue_entry_id, times_are_estimated)
         VALUES ('completed', '2026-12-28', 'Invalid estimated', 'draining', $1, true)`,
        [checkIn.id],
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint: 'chk_activity_logs_estimated_times',
    });

    // fatigue_readonly can SELECT times_are_estimated
    const roCheck = await readonlyPool.query(
      `SELECT times_are_estimated FROM activity_logs LIMIT 1`,
    );
    expect(roCheck.rows).toBeDefined();
  });

  it('auto-calculates duration strictly from same-day timestamps, rejects midnight crossings, and manages timesAreEstimated cleanly', async () => {
    // Template with defaultDurationMinutes should NOT silently populate durationMinutes when timestamps are omitted
    const tmplRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-templates',
      payload: {
        name: 'Grocery shopping',
        kind: 'draining',
        defaultDurationMinutes: 45,
      },
    });
    const tmpl = tmplRes.json<ActivityTemplate>();

    const noTimesRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityTemplateId: tmpl.id,
        activityDate: '2026-12-29',
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      },
    });
    expect(noTimesRes.statusCode).toBe(201);
    const noTimesAct = noTimesRes.json<ActivityLogMutationResponse>().activity;
    expect(noTimesAct.durationMinutes).toBeNull();
    expect(noTimesAct.timesAreEstimated).toBe(false);

    // Rejects timesAreEstimated: true without startedAt
    const invalidEstRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityName: 'Bad estimate',
        kind: 'draining',
        activityDate: '2026-12-29',
        timesAreEstimated: true,
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      },
    });
    expect(invalidEstRes.statusCode).toBe(400);

    // Rejects midnight-crossing timestamps on POST
    const midnightCreateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityName: 'Midnight crossing',
        kind: 'draining',
        activityDate: '2026-12-29',
        startedAt: nzDateAndTimeToIso('2026-12-29', '23:30'),
        endedAt: nzDateAndTimeToIso('2026-12-30', '00:30'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      },
    });
    expect(midnightCreateRes.statusCode).toBe(400);

    // Accepts same-day timestamps with timesAreEstimated: true and computes duration automatically
    const validEstRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityName: 'Estimated walk',
        kind: 'draining',
        activityDate: '2026-12-29',
        startedAt: nzDateAndTimeToIso('2026-12-29', '14:00'),
        endedAt: nzDateAndTimeToIso('2026-12-29', '15:30'),
        timesAreEstimated: true,
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      },
    });
    expect(validEstRes.statusCode).toBe(201);
    const validEstAct = validEstRes.json<ActivityLogMutationResponse>().activity;
    expect(validEstAct.durationMinutes).toBe(90);
    expect(validEstAct.timesAreEstimated).toBe(true);

    // PATCH clearing startedAt & endedAt clears durationMinutes AND resets timesAreEstimated to false
    const clearTimesRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${validEstAct.id}`,
      payload: { startedAt: null, endedAt: null },
    });
    expect(clearTimesRes.statusCode).toBe(200);
    const cleared = clearTimesRes.json<ActivityLog>();
    expect(cleared.startedAt).toBeNull();
    expect(cleared.endedAt).toBeNull();
    expect(cleared.durationMinutes).toBeNull();
    expect(cleared.timesAreEstimated).toBe(false);

    // Start & Finish rejects midnight crossing and persists timesAreEstimated
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityName: 'Evening reading',
        kind: 'neutral',
        startedAt: nzDateAndTimeToIso('2026-12-29', '22:30'),
      },
    });
    expect(startRes.statusCode).toBe(201);
    const started = startRes.json<ActivityLogMutationResponse>().activity;

    const badFinishRes = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-logs/${started.id}/finish`,
      payload: {
        endedAt: nzDateAndTimeToIso('2026-12-30', '00:15'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      },
    });
    expect(badFinishRes.statusCode).toBe(400);

    const goodFinishRes = await app.inject({
      method: 'POST',
      url: `/api/v1/activity-logs/${started.id}/finish`,
      payload: {
        endedAt: nzDateAndTimeToIso('2026-12-29', '23:15'),
        timesAreEstimated: true,
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      },
    });
    expect(goodFinishRes.statusCode).toBe(200);
    const finished = goodFinishRes.json<ActivityLogMutationResponse>().activity;
    expect(finished.durationMinutes).toBe(45);
    expect(finished.timesAreEstimated).toBe(true);
  });

  it('detects chronological anomalies via GET /api/v1/data-checks/chronology and clears them after edits', async () => {
    // 1. Clean empty DB -> 0 issues
    const emptyCheck = await app.inject({
      method: 'GET',
      url: '/api/v1/data-checks/chronology',
    });
    expect(emptyCheck.statusCode).toBe(200);
    expect(emptyCheck.json<ChronologyCheckResponse>().summary.totalIssues).toBe(0);

    // 2. Seed two retroactive check-ins on 2026-12-28 (evening & morning) + one on 2026-12-27
    const eveningCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 7, entryDate: '2026-12-28', timeOfDay: 'evening' },
      })
    ).json<FatigueEntry>();

    const morningCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 4, entryDate: '2026-12-28', timeOfDay: 'morning' },
      })
    ).json<FatigueEntry>();

    const prevDayCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 5, entryDate: '2026-12-27', timeOfDay: 'afternoon' },
      })
    ).json<FatigueEntry>();

    // Activity 1: inverted start (evening) -> end (morning), plus estimated times
    const act1 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Out-of-order walk',
          kind: 'draining',
          activityDate: '2026-12-28',
          startedAt: nzDateAndTimeToIso('2026-12-28', '10:00'),
          endedAt: nzDateAndTimeToIso('2026-12-28', '11:00'),
          timesAreEstimated: true,
          startFatigueCheckIn: { mode: 'existing', fatigueEntryId: eveningCheckIn.id },
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: morningCheckIn.id },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;

    // Activity 2: overlaps Activity 1 AND links prevDayCheckIn (2026-12-27) while activityDate is 2026-12-28
    const act2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Overlapping errands',
          kind: 'draining',
          activityDate: '2026-12-28',
          startedAt: nzDateAndTimeToIso('2026-12-28', '10:30'),
          endedAt: nzDateAndTimeToIso('2026-12-28', '11:30'),
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: prevDayCheckIn.id },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;

    // Query strictly for 2026-12-28 -> MUST still catch prevDayCheckIn date mismatch even though 2026-12-27 is outside [from, to]!
    const checkRes = await app.inject({
      method: 'GET',
      url: '/api/v1/data-checks/chronology?from=2026-12-28&to=2026-12-28',
    });
    expect(checkRes.statusCode).toBe(200);
    const data = checkRes.json<ChronologyCheckResponse>();
    const codes = new Set(data.items.map((i) => i.code));
    expect(codes.has('start_checkin_after_end_checkin')).toBe(true);
    expect(codes.has('checkin_time_conflicts_with_activity')).toBe(true);
    expect(codes.has('overlapping_activities')).toBe(true);
    expect(codes.has('checkin_date_mismatch')).toBe(true);

    const overlapItem = data.items.find((i) => i.code === 'overlapping_activities');
    expect(overlapItem?.timesAreEstimated).toBe(true);

    // Fix anomalies via standard PATCH endpoints:
    // Fix act1: swap start/end check-ins so morning is start and evening is end (and update times to 09:00–18:00 or adjust eveningCheckIn to morning)
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/fatigue-entries/${eveningCheckIn.id}`,
      payload: { timeOfDay: 'morning' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${act1.id}`,
      payload: {
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: morningCheckIn.id },
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: eveningCheckIn.id },
      },
    });
    // Fix act2: shift times to 11:00–12:00 (touching, non-overlapping) and fix prevDayCheckIn date & timeOfDay
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/fatigue-entries/${prevDayCheckIn.id}`,
      payload: { entryDate: '2026-12-28', timeOfDay: 'afternoon' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${act2.id}`,
      payload: {
        startedAt: nzDateAndTimeToIso('2026-12-28', '11:00'),
        endedAt: nzDateAndTimeToIso('2026-12-28', '12:00'),
      },
    });

    const afterFixRes = await app.inject({
      method: 'GET',
      url: '/api/v1/data-checks/chronology?from=2026-12-28&to=2026-12-28',
    });
    expect(afterFixRes.statusCode).toBe(200);
    expect(afterFixRes.json<ChronologyCheckResponse>().summary.totalIssues).toBe(0);
  });
});
