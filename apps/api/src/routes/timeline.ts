import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import {
  ApiErrorEnvelopeSchema,
  TimelineQuerySchema,
  TimelineResponseSchema,
  addCalendarDays,
  getNzDateString,
  getStartOfNzWeek,
  type TimelineDay,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, dailyContextEntries, fatigueEntries, upcomingEvents } from '../db/schema.js';
import {
  serializeDailyContextEntry,
  serializeFatigueEntry,
  serializeUpcomingEvent,
} from '../db/serializers.js';
import {
  fetchLinkedActivitiesByFatigueIds,
  hydrateActivityLogs,
} from '../services/activityCheckIns.js';
import { buildErrorEnvelope } from '../utils/errors.js';

export interface TimelineRouteOptions {
  db: DbClient['db'];
}

const MAX_TIMELINE_DAYS = 366;

function enumerateDatesInclusive(from: string, to: string): string[] {
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    dates.push(cursor);
    if (dates.length > MAX_TIMELINE_DAYS) {
      return dates;
    }
    cursor = addCalendarDays(cursor, 1);
  }
  return dates;
}

export const timelineRoutes: FastifyPluginAsync<TimelineRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/timeline',
    {
      schema: {
        summary:
          'Unified day-grouped chronological timeline (daily context, fatigue check-ins, completed activities, active upcoming events)',
        tags: ['Timeline'],
        querystring: TimelineQuerySchema,
        response: {
          200: TimelineResponseSchema,
          400: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const todayNz = getNzDateString();
      let from: string;
      let to: string;

      if (request.query.from && request.query.to) {
        from = request.query.from;
        to = request.query.to;
      } else if (request.query.from) {
        from = request.query.from;
        to = request.query.from;
      } else if (request.query.to) {
        from = request.query.to;
        to = request.query.to;
      } else {
        from = getStartOfNzWeek(todayNz);
        to = addCalendarDays(from, 6);
      }

      const dates = enumerateDatesInclusive(from, to);
      if (dates.length > MAX_TIMELINE_DAYS) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              `Timeline range cannot exceed ${MAX_TIMELINE_DAYS} days`,
              [{ path: 'to', message: `Range exceeds maximum of ${MAX_TIMELINE_DAYS} days` }],
            ),
          );
      }

      const [contextRows, fatigueRows, activityRows, eventRows] = await Promise.all([
        opts.db
          .select()
          .from(dailyContextEntries)
          .where(
            and(gte(dailyContextEntries.entryDate, from), lte(dailyContextEntries.entryDate, to)),
          )
          .orderBy(asc(dailyContextEntries.entryDate), asc(dailyContextEntries.createdAt)),
        opts.db
          .select()
          .from(fatigueEntries)
          .where(and(gte(fatigueEntries.entryDate, from), lte(fatigueEntries.entryDate, to)))
          .orderBy(
            asc(fatigueEntries.entryDate),
            sql`${fatigueEntries.occurredAt} ASC NULLS LAST`,
            asc(fatigueEntries.recordedAt),
          ),
        opts.db
          .select()
          .from(activityLogs)
          .where(
            and(
              eq(activityLogs.status, 'completed'),
              gte(activityLogs.activityDate, from),
              lte(activityLogs.activityDate, to),
            ),
          )
          .orderBy(
            asc(activityLogs.activityDate),
            sql`${activityLogs.startedAt} ASC NULLS LAST`,
            asc(activityLogs.createdAt),
          ),
        opts.db
          .select()
          .from(upcomingEvents)
          .where(
            and(
              eq(upcomingEvents.status, 'upcoming'),
              gte(upcomingEvents.eventDate, from),
              lte(upcomingEvents.eventDate, to),
            ),
          )
          .orderBy(
            asc(upcomingEvents.eventDate),
            sql`${upcomingEvents.startTime} ASC NULLS LAST`,
            asc(upcomingEvents.createdAt),
          ),
      ]);

      const [linkedMap, hydratedActivities] = await Promise.all([
        fetchLinkedActivitiesByFatigueIds(
          opts.db,
          fatigueRows.map((row) => row.id),
        ),
        hydrateActivityLogs(opts.db, activityRows),
      ]);

      const dayMap = new Map<string, TimelineDay>();
      for (const date of dates) {
        dayMap.set(date, {
          date,
          dailyContext: [],
          fatigueEntries: [],
          activities: [],
          upcomingEvents: [],
        });
      }

      for (const row of contextRows) {
        dayMap.get(row.entryDate)?.dailyContext.push(serializeDailyContextEntry(row));
      }

      for (const row of fatigueRows) {
        dayMap
          .get(row.entryDate)
          ?.fatigueEntries.push(serializeFatigueEntry(row, linkedMap.get(row.id) ?? []));
      }

      for (const log of hydratedActivities) {
        dayMap.get(log.activityDate)?.activities.push(log);
      }

      for (const row of eventRows) {
        dayMap.get(row.eventDate)?.upcomingEvents.push(serializeUpcomingEvent(row));
      }

      return {
        from,
        to,
        days: dates.map((date) => dayMap.get(date)!),
      };
    },
  );
};
