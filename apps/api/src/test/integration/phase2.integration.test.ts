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
  type FatigueEntry,
  type UpcomingEvent,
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

describe('Phase 2 Strictly Single-Day Upcoming Events & Post-Event Conversion integration', () => {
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

  it('verifies migration 0007 schema, constraints, FK, readonly grants, and OpenAPI routes', async () => {
    // OpenAPI publishes all Phase 2 event endpoints
    const openApiRes = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(openApiRes.statusCode).toBe(200);
    const spec = openApiRes.json<{ paths: Record<string, unknown> }>();
    expect(spec.paths['/api/v1/events']).toBeDefined();
    expect(spec.paths['/api/v1/events/pending-conversion']).toBeDefined();
    expect(spec.paths['/api/v1/events/{id}']).toBeDefined();
    expect(spec.paths['/api/v1/events/{id}/convert']).toBeDefined();

    // Check DB constraints and FK on activity_logs.source_event_id
    const fkCheck = await dbClient.pool.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE conname = 'fk_activity_logs_source_event'`,
    );
    expect(fkCheck.rows).toHaveLength(1);

    await expect(
      dbClient.pool.query(
        `INSERT INTO upcoming_events (title, event_date, kind) VALUES ('   ', '2027-01-05', 'draining')`,
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'chk_upcoming_events_title_nonempty' });

    await expect(
      dbClient.pool.query(
        `INSERT INTO upcoming_events (title, event_date, status) VALUES ('Test', '2027-01-05', 'invalid_status')`,
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'chk_upcoming_events_status' });

    // fatigue_readonly can SELECT upcoming_events but cannot INSERT
    const roSelect = await readonlyPool.query(`SELECT id, title, event_date FROM upcoming_events`);
    expect(roSelect.rows).toEqual([]);
    await expect(
      readonlyPool.query(
        `INSERT INTO upcoming_events (title, event_date) VALUES ('Blocked', '2027-01-05')`,
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('supports CRUD, template kind defaulting, HH:mm startTime serialization, and strict < todayNz pending-conversion filtering', async () => {
    const todayNz = getNzDateString();
    const yesterdayNz = addCalendarDays(todayNz, -1);
    const twoDaysAgoNz = addCalendarDays(todayNz, -2);
    const tomorrowNz = addCalendarDays(todayNz, 1);

    const tmpl = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-templates',
        payload: {
          name: 'Physio session',
          kind: 'restorative',
          category: 'Health',
          defaultDurationMinutes: 45,
        },
      })
    ).json<ActivityTemplate>();

    // Missing template -> 404
    const missingTmplRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events',
      payload: {
        title: 'Bad template',
        eventDate: tomorrowNz,
        activityTemplateId: '11111111-1111-4111-8111-111111111111',
      },
    });
    expect(missingTmplRes.statusCode).toBe(404);

    // Create template-backed event without explicit kind -> inherits 'restorative'
    const pastTmplEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Physio session',
          eventDate: twoDaysAgoNz,
          startTime: '09:30',
          activityTemplateId: tmpl.id,
          notes: 'Bring notes',
        },
      })
    ).json<UpcomingEvent>();
    expect(pastTmplEvent.kind).toBe('restorative');
    expect(pastTmplEvent.startTime).toBe('09:30');
    expect(pastTmplEvent.status).toBe('upcoming');

    // Create ad-hoc past event without kind -> defaults to 'draining'
    const pastUntimedEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Dentist appointment',
          eventDate: yesterdayNz,
        },
      })
    ).json<UpcomingEvent>();
    expect(pastUntimedEvent.kind).toBe('draining');
    expect(pastUntimedEvent.startTime).toBeNull();

    // Create event scheduled for TODAY (must NOT appear in pending-conversion!)
    const todayEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Afternoon coffee',
          eventDate: todayNz,
          startTime: '14:00',
          kind: 'neutral',
        },
      })
    ).json<UpcomingEvent>();

    // Create future event
    const futureEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Family lunch',
          eventDate: tomorrowNz,
          startTime: '12:30',
          kind: 'draining',
        },
      })
    ).json<UpcomingEvent>();

    // Pending conversion returns ONLY strictly past upcoming events sorted ASC
    const pendingRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/pending-conversion',
    });
    expect(pendingRes.statusCode).toBe(200);
    const pendingIds = pendingRes.json<{ items: UpcomingEvent[] }>().items.map((e) => e.id);
    expect(pendingIds).toEqual([pastTmplEvent.id, pastUntimedEvent.id]);

    // List events filtered by from=todayNz to=tomorrowNz -> returns todayEvent then futureEvent
    const upcomingWindowRes = await app.inject({
      method: 'GET',
      url: `/api/v1/events?status=upcoming&from=${todayNz}&to=${tomorrowNz}`,
    });
    expect(upcomingWindowRes.statusCode).toBe(200);
    expect(upcomingWindowRes.json<{ items: UpcomingEvent[] }>().items.map((e) => e.id)).toEqual([
      todayEvent.id,
      futureEvent.id,
    ]);

    // PATCH updates title, startTime, and non-converted status ('completed_without_log' / 'cancelled')
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${pastUntimedEvent.id}`,
      payload: {
        title: 'Dentist checkup',
        status: 'completed_without_log',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json<UpcomingEvent>().status).toBe('completed_without_log');

    // Dismissed event disappears from pending-conversion immediately
    const pendingAfterDismiss = await app.inject({
      method: 'GET',
      url: '/api/v1/events/pending-conversion',
    });
    expect(pendingAfterDismiss.json<{ items: UpcomingEvent[] }>().items.map((e) => e.id)).toEqual([
      pastTmplEvent.id,
    ]);

    // DELETE removes event cleanly
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/events/${futureEvent.id}`,
    });
    expect(delRes.statusCode).toBe(204);

    const delAgain = await app.inject({
      method: 'DELETE',
      url: `/api/v1/events/${futureEvent.id}`,
    });
    expect(delAgain.statusCode).toBe(404);
  });

  it('atomically converts upcoming events carrying startTime forward, auto-calculating duration, enforcing single-day bounds, and blocking duplicate/non-upcoming conversion', async () => {
    const todayNz = getNzDateString();
    const yesterdayNz = addCalendarDays(todayNz, -1);

    const tmpl = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/activity-templates',
        payload: {
          name: 'Physio session',
          kind: 'restorative',
          category: 'Health',
          defaultDurationMinutes: 45,
        },
      })
    ).json<ActivityTemplate>();

    const timedEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Physio session',
          eventDate: yesterdayNz,
          startTime: '10:00',
          activityTemplateId: tmpl.id,
          notes: 'Shoulder mobility',
        },
      })
    ).json<UpcomingEvent>();

    // Seed an existing check-in on yesterdayNz to attach as starting fatigue
    const existingStart = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/fatigue-entries',
        payload: {
          fatigueLevel: 6,
          entryDate: yesterdayNz,
          occurredAt: nzDateAndTimeToIso(yesterdayNz, '09:50'),
        },
      })
    ).json<FatigueEntry>();

    // Reject midnight-crossing conversion (400) — event must remain 'upcoming'
    const badMidnightRes = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${timedEvent.id}/convert`,
      payload: {
        endedAt: nzDateAndTimeToIso(todayNz, '00:15'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
      },
    });
    expect(badMidnightRes.statusCode).toBe(400);

    // Reject endedAt < carried-forward startedAt (10:00) (400)
    const badOrderRes = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${timedEvent.id}/convert`,
      payload: {
        endedAt: nzDateAndTimeToIso(yesterdayNz, '09:30'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
      },
    });
    expect(badOrderRes.statusCode).toBe(400);

    // Valid conversion: omit startedAt so event.startTime ('10:00') carries forward in Pacific/Auckland,
    // pass endedAt ('10:45'), timesAreEstimated: true, existing start + inline new end check-in
    const convertRes = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${timedEvent.id}/convert`,
      payload: {
        endedAt: nzDateAndTimeToIso(yesterdayNz, '10:45'),
        timesAreEstimated: true,
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: existingStart.id },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 4, notes: 'Felt looser' },
      },
    });
    expect(convertRes.statusCode).toBe(201);
    const converted = convertRes.json<ActivityLogMutationResponse>();
    expect(converted.activity.status).toBe('completed');
    expect(converted.activity.sourceEventId).toBe(timedEvent.id);
    expect(converted.activity.activityDate).toBe(yesterdayNz);
    expect(converted.activity.startedAt).toBe(nzDateAndTimeToIso(yesterdayNz, '10:00'));
    expect(converted.activity.endedAt).toBe(nzDateAndTimeToIso(yesterdayNz, '10:45'));
    expect(converted.activity.durationMinutes).toBe(45);
    expect(converted.activity.timesAreEstimated).toBe(true);
    expect(converted.activity.category).toBe('Health');
    expect(converted.activity.activityTemplateId).toBe(tmpl.id);
    expect(converted.activity.notes).toBe('Shoulder mobility');
    expect(converted.activity.startFatigueEntryId).toBe(existingStart.id);
    expect(converted.activity.endFatigueEntry?.fatigueLevel).toBe(4);
    expect(converted.activity.endFatigueEntry?.occurredAt).toBe(
      nzDateAndTimeToIso(yesterdayNz, '10:45'),
    );
    expect(converted.createdFatigueEntryIds).toHaveLength(1);
    expect(converted.createdFatigueEntryIds[0]).toBe(converted.activity.endFatigueEntryId);

    // Duplicate conversion must fail with 409 and NOT create orphan check-ins
    const fatigueBeforeDup = await dbClient.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM fatigue_entries`,
    );
    const dupRes = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${timedEvent.id}/convert`,
      payload: {
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      },
    });
    expect(dupRes.statusCode).toBe(409);
    const fatigueAfterDup = await dbClient.pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM fatigue_entries`,
    );
    expect(fatigueAfterDup.rows[0]!.cnt).toBe(fatigueBeforeDup.rows[0]!.cnt);

    // PATCH changing status of already-converted event returns 409
    const patchConvertedRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${timedEvent.id}`,
      payload: { status: 'cancelled' },
    });
    expect(patchConvertedRes.statusCode).toBe(409);

    // Deleting a converted event keeps the completed activity_log intact with sourceEventId = NULL
    const deleteConvertedRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/events/${timedEvent.id}`,
    });
    expect(deleteConvertedRes.statusCode).toBe(204);

    const logsAfterDelete = await app.inject({
      method: 'GET',
      url: `/api/v1/activity-logs?from=${yesterdayNz}&to=${yesterdayNz}`,
    });
    const preserved = logsAfterDelete
      .json<{ items: ActivityLog[] }>()
      .items.find((l) => l.id === converted.activity.id);
    expect(preserved).toBeDefined();
    expect(preserved?.sourceEventId).toBeNull();

    // Cancelled event cannot be converted (409)
    const cancelledEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: { title: 'Cancelled outing', eventDate: yesterdayNz },
      })
    ).json<UpcomingEvent>();
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/events/${cancelledEvent.id}`,
      payload: { status: 'cancelled' },
    });
    const convertCancelledRes = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${cancelledEvent.id}/convert`,
      payload: { endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 } },
    });
    expect(convertCancelledRes.statusCode).toBe(409);

    // Untimed event conversion without times produces durationMinutes = null and timesAreEstimated = false;
    // overriding kind away from linked template clears activityTemplateId
    const untimedEvent = (
      await app.inject({
        method: 'POST',
        url: '/api/v1/events',
        payload: {
          title: 'Physio session',
          eventDate: yesterdayNz,
          activityTemplateId: tmpl.id,
        },
      })
    ).json<UpcomingEvent>();

    // Reject endedAt without startedAt when event has no startTime
    const untimedBadEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${untimedEvent.id}/convert`,
      payload: {
        endedAt: nzDateAndTimeToIso(yesterdayNz, '11:00'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      },
    });
    expect(untimedBadEnd.statusCode).toBe(400);

    // Reject timesAreEstimated: true without startedAt when event has no startTime
    const untimedBadEst = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${untimedEvent.id}/convert`,
      payload: {
        timesAreEstimated: true,
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      },
    });
    expect(untimedBadEst.statusCode).toBe(400);

    const untimedOk = await app.inject({
      method: 'POST',
      url: `/api/v1/events/${untimedEvent.id}/convert`,
      payload: {
        kind: 'draining', // overrides restorative template -> clears activityTemplateId
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      },
    });
    expect(untimedOk.statusCode).toBe(201);
    const untimedAct = untimedOk.json<ActivityLogMutationResponse>().activity;
    expect(untimedAct.durationMinutes).toBeNull();
    expect(untimedAct.timesAreEstimated).toBe(false);
    expect(untimedAct.kind).toBe('draining');
    expect(untimedAct.activityTemplateId).toBeNull();
  });
});
