import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import {
  addCalendarDays,
  getNzDateString,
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
      payload: { fatigueLevel: 5, entryDate: '2026-12-28' },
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

    // Migration 0006 dropped time_of_day, is_crash_flare, and idx_fatigue_entries_crash
    const droppedCols = await dbClient.pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public'
         AND ((table_name = 'fatigue_entries' AND column_name IN ('time_of_day', 'is_crash_flare'))
           OR (table_name = 'activity_logs' AND column_name = 'time_of_day'))`,
    );
    expect(droppedCols.rows).toHaveLength(0);

    const droppedIdx = await dbClient.pool.query(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'fatigue_entries' AND indexname = 'idx_fatigue_entries_crash'`,
    );
    expect(droppedIdx.rows).toHaveLength(0);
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

    // 2. Seed two retroactive timed check-ins on 2026-12-28 (18:00 & 09:30) + one on 2026-12-27
    const eveningCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 7,
          entryDate: '2026-12-28',
          occurredAt: nzDateAndTimeToIso('2026-12-28', '18:00'),
        },
      })
    ).json<FatigueEntry>();

    const morningCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 4,
          entryDate: '2026-12-28',
          occurredAt: nzDateAndTimeToIso('2026-12-28', '09:30'),
        },
      })
    ).json<FatigueEntry>();

    const prevDayCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 5,
          entryDate: '2026-12-27',
          occurredAt: nzDateAndTimeToIso('2026-12-27', '15:00'),
        },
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
    // Fix act1: adjust eveningCheckIn occurredAt to 11:00 and swap start/end check-ins so 09:30 is start and 11:00 is end
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/fatigue-entries/${eveningCheckIn.id}`,
      payload: { occurredAt: nzDateAndTimeToIso('2026-12-28', '11:00') },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/activity-logs/${act1.id}`,
      payload: {
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: morningCheckIn.id },
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: eveningCheckIn.id },
      },
    });
    // Fix act2: shift times to 11:00–12:00 (touching, non-overlapping) and fix prevDayCheckIn date & occurredAt
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/fatigue-entries/${prevDayCheckIn.id}`,
      payload: {
        entryDate: '2026-12-28',
        occurredAt: nzDateAndTimeToIso('2026-12-28', '12:00'),
      },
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

  it('enforces migration 0005 occurred_at schema, readonly grant, and resolves Scenarios A & B1–B6 cleanly', async () => {
    const todayNz = getNzDateString();
    const yesterdayNz = addCalendarDays(todayNz, -1);

    // fatigue_readonly can SELECT occurred_at and idx_fatigue_entries_date_occurred exists
    const roCheck = await readonlyPool.query(
      `SELECT occurred_at, recorded_at FROM fatigue_entries LIMIT 1`,
    );
    expect(roCheck.rows).toBeDefined();
    const idxCheck = await dbClient.pool.query(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'fatigue_entries' AND indexname = 'idx_fatigue_entries_date_occurred'`,
    );
    expect(idxCheck.rows).toHaveLength(1);

    const t0900 = nzDateAndTimeToIso(todayNz, '09:00');
    const t1000 = nzDateAndTimeToIso(todayNz, '10:00');
    const t1100 = nzDateAndTimeToIso(todayNz, '11:00');
    const t1200 = nzDateAndTimeToIso(todayNz, '12:00');
    const t1300 = nzDateAndTimeToIso(todayNz, '13:00');
    const t1400 = nzDateAndTimeToIso(todayNz, '14:00');
    const t1500 = nzDateAndTimeToIso(todayNz, '15:00');
    const t1600 = nzDateAndTimeToIso(todayNz, '16:00');

    // Scenario A: Edit earlier-today activity (09:00-10:00, end at 10:00) to add a NEW start check-in
    const seedEndA = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 6,
          entryDate: todayNz,
          occurredAt: t1000,
          notes: 'End A',
        },
      })
    ).json<FatigueEntry>();
    expect(seedEndA.occurredAt).toBe(t1000);

    const actA = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Morning Walk',
          kind: 'draining',
          activityDate: todayNz,
          startedAt: t0900,
          endedAt: t1000,
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: seedEndA.id },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;

    const patchedA = (
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/activity-logs/${actA.id}`,
        payload: { startFatigueCheckIn: { mode: 'new', fatigueLevel: 3, notes: 'Start A' } },
      })
    ).json<ActivityLog>();
    expect(patchedA.startFatigueEntry?.occurredAt).toBe(t0900);

    // Scenario B1: Replace end check-in via PATCH -> occurredAt defaults to endedAt (10:00)
    const replacedEndB1 = (
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/activity-logs/${actA.id}`,
        payload: { endFatigueCheckIn: { mode: 'new', fatigueLevel: 5, notes: 'Replaced End B1' } },
      })
    ).json<ActivityLog>();
    expect(replacedEndB1.endFatigueEntry?.occurredAt).toBe(t1000);

    // Scenario B2: Retroactive POST completed activity with new start & end
    const actB2 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Late Morning Task',
          kind: 'draining',
          activityDate: todayNz,
          startedAt: t1100,
          endedAt: t1200,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    expect(actB2.startFatigueEntry?.occurredAt).toBe(t1100);
    expect(actB2.endFatigueEntry?.occurredAt).toBe(t1200);

    // Scenario B3: Start Now with earlier startedAt (13:00), no start check-in -> Finish with endedAt (14:00) & new start + end
    const startedB3 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs/start',
        payload: {
          activityName: 'Afternoon Call',
          kind: 'draining',
          startedAt: t1300,
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    const finishedB3 = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/activity-logs/${startedB3.id}/finish`,
        payload: {
          endedAt: t1400,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    expect(finishedB3.startFatigueEntry?.occurredAt).toBe(t1300);
    expect(finishedB3.endFatigueEntry?.occurredAt).toBe(t1400);

    // Also verify POST /start with custom startedAt + inline start check-in sets occurredAt = startedAt
    const startedWithCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs/start',
        payload: {
          activityName: 'Quick Stretch',
          kind: 'restorative',
          startedAt: t1500,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    expect(startedWithCheckIn.startFatigueEntry?.occurredAt).toBe(t1500);
    await app.inject({ method: 'DELETE', url: `/api/v1/activity-logs/${startedWithCheckIn.id}` });

    // Scenario B4: POST completed with new start + existing end at 16:00
    const existingEndB4 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 5, entryDate: todayNz, occurredAt: t1600 },
      })
    ).json<FatigueEntry>();
    const actB4 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Reading',
          kind: 'neutral',
          activityDate: todayNz,
          startedAt: t1500,
          endedAt: t1600,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: existingEndB4.id },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    expect(actB4.startFatigueEntry?.occurredAt).toBe(t1500);

    // Scenario B5: Untimed today activity with explicit null occurredAt -> occurredAt is null; untimed without explicit null -> defaults to now
    const actB5 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Untimed Chores',
          kind: 'draining',
          activityDate: todayNz,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 3, occurredAt: null },
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 5, occurredAt: null },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    expect(actB5.startFatigueEntry?.occurredAt).toBeNull();
    expect(actB5.endFatigueEntry?.occurredAt).toBeNull();

    // Scenario B6: Yesterday timed activity -> check-in gets yesterday's 09:00 occurredAt; untimed yesterday -> null
    const y0900 = nzDateAndTimeToIso(yesterdayNz, '09:00');
    const y1000 = nzDateAndTimeToIso(yesterdayNz, '10:00');
    const actB6 = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Yesterday Walk',
          kind: 'draining',
          activityDate: yesterdayNz,
          startedAt: y0900,
          endedAt: y1000,
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        },
      })
    ).json<ActivityLogMutationResponse>().activity;
    const patchedB6 = (
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/activity-logs/${actB6.id}`,
        payload: { startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 } },
      })
    ).json<ActivityLog>();
    expect(patchedB6.startFatigueEntry?.occurredAt).toBe(y0900);
    expect(patchedB6.endFatigueEntry?.occurredAt).toBe(y1000);

    // Entire chronology check across yesterday + today MUST report 0 issues!
    const chronRes = await app.inject({
      method: 'GET',
      url: `/api/v1/data-checks/chronology?from=${yesterdayNz}&to=${todayNz}`,
    });
    expect(chronRes.statusCode).toBe(200);
    expect(chronRes.json<ChronologyCheckResponse>().summary.totalIssues).toBe(0);
  });

  it('supports standalone fatigue occurredAt defaults, editing, clearing, cross-day rejection, and occurredAt ordering', async () => {
    const todayNz = getNzDateString();
    const yesterdayNz = addCalendarDays(todayNz, -1);

    // 1. Live standalone check-in (today without explicit occurredAt) -> occurredAt defaults to now
    const live = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 5 },
      })
    ).json<FatigueEntry>();
    expect(live.occurredAt).not.toBeNull();
    expect(getNzDateString(new Date(live.occurredAt!))).toBe(todayNz);

    // 2. Explicit null occurredAt on today -> untimed (occurredAt is null)
    const untimedToday = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 4, entryDate: todayNz, occurredAt: null },
      })
    ).json<FatigueEntry>();
    expect(untimedToday.occurredAt).toBeNull();

    // 3. Prior-day retroactive without explicit occurredAt -> occurredAt is null
    const priorDay = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: { fatigueLevel: 6, entryDate: yesterdayNz },
      })
    ).json<FatigueEntry>();
    expect(priorDay.occurredAt).toBeNull();

    // 4. Cross-day occurredAt rejected with 400 on POST & PATCH
    const badPost = await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: {
        fatigueLevel: 5,
        entryDate: todayNz,
        occurredAt: nzDateAndTimeToIso(yesterdayNz, '09:00'),
      },
    });
    expect(badPost.statusCode).toBe(400);

    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/fatigue-entries/${live.id}`,
      payload: { occurredAt: nzDateAndTimeToIso(yesterdayNz, '09:00') },
    });
    expect(badPatch.statusCode).toBe(400);

    // 5. PATCH occurredAt updates domain time while preserving immutable recordedAt
    const t0830 = nzDateAndTimeToIso(todayNz, '08:30');
    const updated = (
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/fatigue-entries/${live.id}`,
        payload: { occurredAt: t0830 },
      })
    ).json<FatigueEntry>();
    expect(updated.occurredAt).toBe(t0830);
    expect(updated.recordedAt).toBe(live.recordedAt);

    // 6. PATCH entryDate without explicit occurredAt clears stale occurredAt to null
    const movedDay = (
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/fatigue-entries/${live.id}`,
        payload: { entryDate: yesterdayNz },
      })
    ).json<FatigueEntry>();
    expect(movedDay.entryDate).toBe(yesterdayNz);
    expect(movedDay.occurredAt).toBeNull();
    expect(movedDay.recordedAt).toBe(live.recordedAt);

    // 7. GET /api/v1/fatigue-entries sorts by entry_date DESC, occurred_at DESC NULLS LAST
    const earlyToday = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 3,
          entryDate: todayNz,
          occurredAt: nzDateAndTimeToIso(todayNz, '08:00'),
        },
      })
    ).json<FatigueEntry>();
    const lateToday = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 7,
          entryDate: todayNz,
          occurredAt: nzDateAndTimeToIso(todayNz, '15:00'),
        },
      })
    ).json<FatigueEntry>();
    // Create a chronologically earlier check-in AFTER lateToday to verify sort uses occurredAt, not recordedAt
    const midToday = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 5,
          entryDate: todayNz,
          occurredAt: nzDateAndTimeToIso(todayNz, '11:30'),
        },
      })
    ).json<FatigueEntry>();

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/fatigue-entries?from=${todayNz}&to=${todayNz}`,
    });
    expect(listRes.statusCode).toBe(200);
    const ids = listRes.json<{ items: FatigueEntry[] }>().items.map((e) => e.id);
    expect(ids).toEqual([lateToday.id, midToday.id, earlyToday.id, untimedToday.id]);
  });
});
