import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import {
  addCalendarDays,
  getNzDateString,
  nzDateAndTimeToIso,
  type ActivityLogMutationResponse,
  type ActivityTemplate,
  type DailyFactorTemplate,
  type ExportJsonSnapshot,
  type FatigueEntry,
  type TimelineResponse,
  type UpcomingEvent,
  type UserSettings,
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

describe('Phase 3 Unified Timeline, Settings, One-Way Exports & v_unified_timeline integration', () => {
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
      `TRUNCATE TABLE daily_context_entries, daily_factor_templates, activity_logs, upcoming_events, activity_templates, fatigue_entries RESTART IDENTITY CASCADE;`,
    );
    await dbClient.pool.query(
      `INSERT INTO user_settings (id, theme) VALUES (1, 'light')
       ON CONFLICT (id) DO UPDATE SET theme = 'light';`,
    );
  });

  afterAll(async () => {
    if (dbClient) {
      await dbClient.pool.query(
        `INSERT INTO user_settings (id, theme) VALUES (1, 'light')
         ON CONFLICT (id) DO UPDATE SET theme = 'light';`,
      );
    }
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

  it('publishes Phase 3 endpoints in OpenAPI 3.1 and supports GET/PATCH /api/v1/settings', async () => {
    const openApiRes = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(openApiRes.statusCode).toBe(200);
    const spec = openApiRes.json<{ paths: Record<string, unknown> }>();
    expect(spec.paths['/api/v1/settings']).toBeDefined();
    expect(spec.paths['/api/v1/timeline']).toBeDefined();
    expect(spec.paths['/api/v1/export/json']).toBeDefined();
    expect(spec.paths['/api/v1/export/csv']).toBeDefined();

    const getInitial = await app.inject({ method: 'GET', url: '/api/v1/settings' });
    expect(getInitial.statusCode).toBe(200);
    const initial = getInitial.json<UserSettings>();
    expect(initial.theme).toBe('light');

    await new Promise((resolve) => setTimeout(resolve, 25));

    const patchDark = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      payload: { theme: 'dark' },
    });
    expect(patchDark.statusCode).toBe(200);
    const updated = patchDark.json<UserSettings>();
    expect(updated.theme).toBe('dark');
    expect(new Date(updated.updatedAt).getTime()).toBeGreaterThan(
      new Date(initial.updatedAt).getTime(),
    );

    // Invalid theme rejected with 400
    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      payload: { theme: 'sepia' },
    });
    expect(badPatch.statusCode).toBe(400);
  });

  it('exposes v_unified_timeline with accurate union semantics, Pacific/Auckland event timestamps, and fatigue_readonly grants across idempotent migrations', async () => {
    const todayNz = getNzDateString();
    const yesterdayNz = addCalendarDays(todayNz, -1);
    const tomorrowNz = addCalendarDays(todayNz, 1);

    // Seed untimed retroactive fatigue check-in
    const retroCheckIn = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          entryDate: yesterdayNz,
          fatigueLevel: 5,
          notes: 'Untimed retro',
        },
      })
    ).json<FatigueEntry>();
    expect(retroCheckIn.occurredAt).toBeNull();

    // Seed completed activity with estimated times + start & end check-ins
    const completedAct = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs',
        payload: {
          activityName: 'Grocery run',
          kind: 'draining',
          category: 'Errands',
          activityDate: todayNz,
          startedAt: nzDateAndTimeToIso(todayNz, '10:00'),
          endedAt: nzDateAndTimeToIso(todayNz, '10:45'),
          timesAreEstimated: true,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
          notes: 'Busy aisles',
        },
      })
    ).json<ActivityLogMutationResponse>();

    // Seed an in-progress activity (must be EXCLUDED from v_unified_timeline and /api/v1/timeline)
    const inProgressAct = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-logs/start',
        payload: {
          activityName: 'Currently reading',
          kind: 'neutral',
          startedAt: nzDateAndTimeToIso(todayNz, '11:00'),
        },
      })
    ).json<ActivityLogMutationResponse>();

    // Seed daily context entry
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: {
        entryDate: todayNz,
        label: 'Illness',
        notes: 'Mild cold',
      },
    });

    // Seed upcoming event (included), converted event (excluded), and cancelled event (excluded)
    const activeEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Physio visit',
          eventDate: tomorrowNz,
          startTime: '14:30',
          kind: 'restorative',
          notes: 'Stretch session',
        },
      })
    ).json<UpcomingEvent>();

    const toConvertEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Converted lunch',
          eventDate: yesterdayNz,
          startTime: '12:00',
          kind: 'draining',
        },
      })
    ).json<UpcomingEvent>();
    await app.inject({
      method: 'POST',
      url: `/api/v1/events/${toConvertEvent.id}/convert`,
      payload: {
        endedAt: nzDateAndTimeToIso(yesterdayNz, '13:00'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      },
    });

    const cancelledEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Cancelled outing',
          eventDate: tomorrowNz,
          kind: 'draining',
        },
      })
    ).json<UpcomingEvent>();
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${cancelledEvent.id}`,
      payload: { status: 'cancelled' },
    });

    // Re-run migrations idempotently to prove view drop -> recreate -> readonly grant reapplication works
    await expect(runMigrations(dbClient.pool)).resolves.toBeUndefined();

    // Query v_unified_timeline via fatigue_readonly
    const viewRes = await readonlyPool.query<{
      item_type: string;
      item_id: string;
      item_date: string;
      item_time: Date | null;
      title: string;
      fatigue_level: number | null;
      start_fatigue_level: number | null;
      end_fatigue_level: number | null;
      times_are_estimated: boolean;
      expected_outcome: string | null;
      category: string | null;
      notes: string | null;
    }>(
      `SELECT item_type, item_id, item_date::text, item_time, title, fatigue_level,
              start_fatigue_level, end_fatigue_level, times_are_estimated, expected_outcome,
              category, notes
       FROM v_unified_timeline
       ORDER BY item_date ASC, item_type ASC`,
    );

    const rows = viewRes.rows;

    // Untimed retro check-in has NULL item_time (does not leak recorded_at)
    const retroRow = rows.find((r) => r.item_id === retroCheckIn.id);
    expect(retroRow).toBeDefined();
    expect(retroRow?.item_type).toBe('fatigue');
    expect(retroRow?.item_date).toBe(yesterdayNz);
    expect(retroRow?.item_time).toBeNull();
    expect(retroRow?.fatigue_level).toBe(5);

    // Completed activity carries start/end fatigue levels, times_are_estimated, expected_outcome, category
    const actRow = rows.find((r) => r.item_id === completedAct.activity.id);
    expect(actRow).toBeDefined();
    expect(actRow?.item_type).toBe('activity');
    expect(actRow?.start_fatigue_level).toBe(4);
    expect(actRow?.end_fatigue_level).toBe(7);
    expect(actRow?.times_are_estimated).toBe(true);
    expect(actRow?.expected_outcome).toBe('draining');
    expect(actRow?.category).toBe('Errands');

    // In-progress activity is excluded
    expect(rows.find((r) => r.item_id === inProgressAct.activity.id)).toBeUndefined();

    // Daily context row present with NULL item_time
    const ctxRow = rows.find((r) => r.item_type === 'daily_context' && r.title === 'Illness');
    expect(ctxRow).toBeDefined();
    expect(ctxRow?.item_date).toBe(todayNz);
    expect(ctxRow?.item_time).toBeNull();

    // Active upcoming event included with exact Pacific/Auckland item_time; converted & cancelled excluded
    const evRow = rows.find((r) => r.item_id === activeEvent.id);
    expect(evRow).toBeDefined();
    expect(evRow?.item_type).toBe('event');
    expect(evRow?.item_time?.toISOString()).toBe(nzDateAndTimeToIso(tomorrowNz, '14:30'));
    expect(evRow?.expected_outcome).toBe('restorative');
    expect(rows.find((r) => r.item_id === toConvertEvent.id)).toBeUndefined();
    expect(rows.find((r) => r.item_id === cancelledEvent.id)).toBeUndefined();

    // fatigue_readonly remains strictly read-only
    await expect(
      readonlyPool.query(`DELETE FROM fatigue_entries WHERE id = $1`, [retroCheckIn.id]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('serves day-grouped GET /api/v1/timeline including neutral unlogged days and excluding in-progress activities & non-upcoming events', async () => {
    const day1 = '2026-12-28';
    const day2 = '2026-12-29';
    const day3 = '2026-12-30';

    // Day 1: daily context + completed activity with start & end check-ins
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: { entryDate: day1, label: 'High stress', notes: 'Deadlines' },
    });
    const actRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityName: 'Deep focus work',
        kind: 'draining',
        category: 'Cognitive',
        activityDate: day1,
        startedAt: nzDateAndTimeToIso(day1, '09:00'),
        endedAt: nzDateAndTimeToIso(day1, '10:30'),
        timesAreEstimated: true,
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 3 },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      },
    });
    const act = actRes.json<ActivityLogMutationResponse>().activity;

    // Day 2: intentionally unlogged (must still appear in response as an empty day)

    // Day 3: untimed check-in + active upcoming event + dismissed event (excluded) + in-progress activity (excluded)
    await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: { entryDate: day3, fatigueLevel: 5, notes: 'Retro day 3' },
    });
    const activeEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Evening walk',
          eventDate: day3,
          startTime: '18:00',
          kind: 'restorative',
        },
      })
    ).json<UpcomingEvent>();
    const dismissedEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: { title: 'Skipped errand', eventDate: day3, kind: 'neutral' },
      })
    ).json<UpcomingEvent>();
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${dismissedEvent.id}`,
      payload: { status: 'completed_without_log' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityName: 'Running task',
        kind: 'neutral',
        startedAt: nzDateAndTimeToIso(day3, '12:00'),
      },
    });

    // Reject reversed range (400)
    const badRange = await app.inject({
      method: 'GET',
      url: `/api/v1/timeline?from=${day3}&to=${day1}`,
    });
    expect(badRange.statusCode).toBe(400);

    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/timeline?from=${day1}&to=${day3}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<TimelineResponse>();
    expect(body.from).toBe(day1);
    expect(body.to).toBe(day3);
    expect(body.days.map((d) => d.date)).toEqual([day1, day2, day3]);

    // Day 1 checks
    expect(body.days[0]!.dailyContext).toHaveLength(1);
    expect(body.days[0]!.dailyContext[0]!.label).toBe('High stress');
    expect(body.days[0]!.activities).toHaveLength(1);
    expect(body.days[0]!.activities[0]!.id).toBe(act.id);
    expect(body.days[0]!.activities[0]!.timesAreEstimated).toBe(true);
    expect(body.days[0]!.activities[0]!.startFatigueEntry?.fatigueLevel).toBe(3);
    expect(body.days[0]!.activities[0]!.endFatigueEntry?.fatigueLevel).toBe(6);
    expect(body.days[0]!.fatigueEntries).toHaveLength(2);
    expect(body.days[0]!.fatigueEntries.every((f) => f.linkedActivities.length === 1)).toBe(true);

    // Day 2 is cleanly empty
    expect(body.days[1]!.dailyContext).toEqual([]);
    expect(body.days[1]!.fatigueEntries).toEqual([]);
    expect(body.days[1]!.activities).toEqual([]);
    expect(body.days[1]!.upcomingEvents).toEqual([]);

    // Day 3 has untimed check-in (occurredAt = null) + active event only (no dismissed event, no in-progress activity)
    expect(body.days[2]!.fatigueEntries).toHaveLength(1);
    expect(body.days[2]!.fatigueEntries[0]!.occurredAt).toBeNull();
    expect(body.days[2]!.activities).toEqual([]);
    expect(body.days[2]!.upcomingEvents.map((e) => e.id)).toEqual([activeEvent.id]);
  });

  it('exports one-way structured JSON and RFC 4180 CSV across all 4 datasets with date filtering and times_are_estimated', async () => {
    const dayA = '2026-12-20';
    const dayB = '2026-12-25';

    // Update theme to dark so settings export reflects live settings
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      payload: { theme: 'dark' },
    });

    const actTemplate = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-templates',
        payload: { name: 'Walk outside', kind: 'restorative', category: 'Physical' },
      })
    ).json<ActivityTemplate>();

    const factorTemplate = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/daily-factor-templates',
        payload: { name: 'Illness', category: 'Health' },
      })
    ).json<DailyFactorTemplate>();

    // Day A records (outside filtered range [dayB, dayB])
    await app.inject({
      method: 'POST',
      url: '/api/v1/fatigue-entries',
      payload: { entryDate: dayA, fatigueLevel: 4, notes: 'Earlier day' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: { entryDate: dayA, factorTemplateId: factorTemplate.id, notes: 'Day A note' },
    });

    // Day B records (inside filtered range) with commas & quotes for RFC 4180 CSV check
    await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs',
      payload: {
        activityTemplateId: actTemplate.id,
        activityDate: dayB,
        startedAt: nzDateAndTimeToIso(dayB, '14:00'),
        endedAt: nzDateAndTimeToIso(dayB, '14:30'),
        timesAreEstimated: true,
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 6, notes: 'Tired, "heavy" legs' },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 4, notes: 'Fresh air helped' },
        notes: 'Park loop, gentle pace',
      },
    });
    // Also add an in-progress activity on dayB (included in JSON, excluded from completed-only CSV activity_logs)
    await app.inject({
      method: 'POST',
      url: '/api/v1/activity-logs/start',
      payload: {
        activityName: 'Reading now',
        kind: 'neutral',
        startedAt: nzDateAndTimeToIso(dayB, '16:00'),
      },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/daily-context',
      payload: {
        entryDate: dayB,
        factorTemplateId: factorTemplate.id,
        notes: 'Still recovering, "mild"',
      },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      payload: {
        title: 'Holiday lunch',
        eventDate: dayB,
        startTime: '12:00',
        kind: 'draining',
        notes: 'Family, noisy',
      },
    });

    // 1. Filtered JSON export keeps full templates + scoped date-bound records
    const jsonRes = await app.inject({
      method: 'GET',
      url: `/api/v1/export/json?from=${dayB}&to=${dayB}`,
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    expect(jsonRes.headers['content-disposition']).toMatch(
      /^attachment; filename="fatigue-manager-export-\d{8}-\d{6}\.json"$/,
    );

    const snapshot = jsonRes.json<ExportJsonSnapshot>();
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.timezone).toBe('Pacific/Auckland');
    expect(snapshot.locale).toBe('en-NZ');
    expect(snapshot.dateRange).toEqual({ from: dayB, to: dayB });
    expect(snapshot.settings.theme).toBe('dark');
    expect(snapshot.activityTemplates.map((t) => t.id)).toEqual([actTemplate.id]);
    expect(snapshot.dailyFactorTemplates.map((t) => t.id)).toEqual([factorTemplate.id]);
    expect(snapshot.fatigueEntries).toHaveLength(2);
    expect(snapshot.activityLogs).toHaveLength(2); // completed + in_progress
    const completedInJson = snapshot.activityLogs.find((a) => a.status === 'completed');
    expect(completedInJson?.timesAreEstimated).toBe(true);
    expect(snapshot.dailyContextEntries).toHaveLength(1);
    expect(snapshot.upcomingEvents).toHaveLength(1);

    // 2. CSV: fatigue_entries (filtered to dayB, verifies RFC 4180 quote escaping)
    const fatigueCsvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/export/csv?dataset=fatigue_entries&from=${dayB}&to=${dayB}`,
    });
    expect(fatigueCsvRes.statusCode).toBe(200);
    expect(fatigueCsvRes.headers['content-type']).toContain('text/csv');
    expect(fatigueCsvRes.headers['content-disposition']).toMatch(
      /^attachment; filename="fatigue-manager-fatigue_entries-\d{8}-\d{6}\.csv"$/,
    );
    expect(
      fatigueCsvRes.body.startsWith(
        'id,entry_date,occurred_at,recorded_at,fatigue_level,notes,created_at,updated_at\r\n',
      ),
    ).toBe(true);
    expect(fatigueCsvRes.body).toContain('"Tired, ""heavy"" legs"');
    expect(fatigueCsvRes.body).not.toContain('Earlier day');

    // 3. CSV: activity_logs (completed only, includes times_are_estimated & start/end fatigue levels)
    const activityCsvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/export/csv?dataset=activity_logs&from=${dayB}&to=${dayB}`,
    });
    expect(activityCsvRes.statusCode).toBe(200);
    const activityLines = activityCsvRes.body.trim().split('\r\n');
    expect(activityLines).toHaveLength(2); // header + 1 completed row (in-progress excluded)
    expect(activityLines[0]).toContain('times_are_estimated');
    expect(activityLines[0]).toContain('start_fatigue_level');
    expect(activityLines[0]).toContain('end_fatigue_level');
    expect(activityLines[1]).toContain('Walk outside');
    expect(activityLines[1]).toContain(',true,30,');
    expect(activityLines[1]).toContain('"Park loop, gentle pace"');
    expect(activityCsvRes.body).not.toContain('Reading now');

    // 4. CSV: daily_context_entries
    const contextCsvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/export/csv?dataset=daily_context_entries&from=${dayB}&to=${dayB}`,
    });
    expect(contextCsvRes.statusCode).toBe(200);
    const contextLines = contextCsvRes.body.trim().split('\r\n');
    expect(contextLines).toHaveLength(2);
    expect(contextLines[1]).toContain('Illness');
    expect(contextLines[1]).toContain('"Still recovering, ""mild"""');

    // 5. CSV: upcoming_events
    const eventCsvRes = await app.inject({
      method: 'GET',
      url: `/api/v1/export/csv?dataset=upcoming_events&from=${dayB}&to=${dayB}`,
    });
    expect(eventCsvRes.statusCode).toBe(200);
    const eventLines = eventCsvRes.body.trim().split('\r\n');
    expect(eventLines).toHaveLength(2);
    expect(eventLines[1]).toContain('Holiday lunch');
    expect(eventLines[1]).toContain(',12:00,');
    expect(eventLines[1]).toContain('"Family, noisy"');

    // Invalid dataset -> 400
    const badCsvRes = await app.inject({
      method: 'GET',
      url: '/api/v1/export/csv?dataset=unknown_table',
    });
    expect(badCsvRes.statusCode).toBe(400);
  });
});
