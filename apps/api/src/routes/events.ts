import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, asc, eq, gte, lt, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  ActivityLogMutationResponseSchema,
  ApiErrorEnvelopeSchema,
  ConvertUpcomingEventSchema,
  CreateUpcomingEventSchema,
  ListUpcomingEventsQuerySchema,
  UpcomingEventSchema,
  UpcomingEventsResponseSchema,
  UpdateUpcomingEventSchema,
  UuidSchema,
  getNzDateString,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityTemplates, upcomingEvents } from '../db/schema.js';
import { serializeUpcomingEvent } from '../db/serializers.js';
import {
  FatigueEntryNotFoundError,
  InvalidCheckInOccurredAtError,
  SameCheckInConflictError,
} from '../services/activityCheckIns.js';
import {
  EventNotFoundError,
  EventNotUpcomingError,
  InvalidConversionTimesError,
  convertUpcomingEventToActivity,
} from '../services/eventConversion.js';
import { buildErrorEnvelope, isPgUniqueViolation, normalizeOptionalText } from '../utils/errors.js';

export interface EventRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

export const eventRoutes: FastifyPluginAsync<EventRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/events',
    {
      schema: {
        summary: 'List strictly single-day upcoming events',
        tags: ['Events'],
        querystring: ListUpcomingEventsQuerySchema,
        response: {
          200: UpcomingEventsResponseSchema,
        },
      },
    },
    async (request) => {
      const { status, from, to } = request.query;
      const conditions: SQL[] = [];

      if (status) {
        conditions.push(eq(upcomingEvents.status, status));
      }
      if (from) {
        conditions.push(gte(upcomingEvents.eventDate, from));
      }
      if (to) {
        conditions.push(lte(upcomingEvents.eventDate, to));
      }

      const rows = await opts.db
        .select()
        .from(upcomingEvents)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          asc(upcomingEvents.eventDate),
          sql`${upcomingEvents.startTime} ASC NULLS LAST`,
          asc(upcomingEvents.createdAt),
        );

      return { items: rows.map(serializeUpcomingEvent) };
    },
  );

  typedApp.get(
    '/api/v1/events/pending-conversion',
    {
      schema: {
        summary:
          'List strictly past upcoming events (event_date < today in Pacific/Auckland) awaiting conversion',
        tags: ['Events'],
        response: {
          200: UpcomingEventsResponseSchema,
        },
      },
    },
    async () => {
      const todayNz = getNzDateString();
      const rows = await opts.db
        .select()
        .from(upcomingEvents)
        .where(and(eq(upcomingEvents.status, 'upcoming'), lt(upcomingEvents.eventDate, todayNz)))
        .orderBy(
          asc(upcomingEvents.eventDate),
          sql`${upcomingEvents.startTime} ASC NULLS LAST`,
          asc(upcomingEvents.createdAt),
        );

      return { items: rows.map(serializeUpcomingEvent) };
    },
  );

  typedApp.post(
    '/api/v1/events',
    {
      schema: {
        summary: 'Create a strictly single-day upcoming event',
        tags: ['Events'],
        body: CreateUpcomingEventSchema,
        response: {
          201: UpcomingEventSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      let template: typeof activityTemplates.$inferSelect | undefined;

      if (body.activityTemplateId) {
        const [found] = await opts.db
          .select()
          .from(activityTemplates)
          .where(eq(activityTemplates.id, body.activityTemplateId));
        if (!found) {
          return reply
            .status(404)
            .send(
              buildErrorEnvelope(
                'TEMPLATE_NOT_FOUND',
                `Activity template ${body.activityTemplateId} not found`,
              ),
            );
        }
        template = found;
      }

      const effectiveKind = body.kind ?? template?.kind ?? 'draining';

      const [inserted] = await opts.db
        .insert(upcomingEvents)
        .values({
          title: body.title.trim(),
          eventDate: body.eventDate,
          startTime: body.startTime ?? null,
          kind: effectiveKind,
          activityTemplateId: template?.id ?? null,
          status: 'upcoming',
          notes: normalizeOptionalText(body.notes),
        })
        .returning();

      return reply.status(201).send(serializeUpcomingEvent(inserted!));
    },
  );

  typedApp.patch(
    '/api/v1/events/:id',
    {
      schema: {
        summary: 'Edit an upcoming event or update its non-converted status',
        tags: ['Events'],
        params: IdParamsSchema,
        body: UpdateUpcomingEventSchema,
        response: {
          200: UpcomingEventSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body;

      const [existing] = await opts.db
        .select()
        .from(upcomingEvents)
        .where(eq(upcomingEvents.id, id));

      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Upcoming event ${id} not found`));
      }

      if (existing.status === 'converted' && body.status !== undefined) {
        return reply
          .status(409)
          .send(
            buildErrorEnvelope(
              'EVENT_ALREADY_CONVERTED',
              'Cannot change status of an event that has already been converted into an activity log',
            ),
          );
      }

      if (body.activityTemplateId) {
        const [found] = await opts.db
          .select()
          .from(activityTemplates)
          .where(eq(activityTemplates.id, body.activityTemplateId));
        if (!found) {
          return reply
            .status(404)
            .send(
              buildErrorEnvelope(
                'TEMPLATE_NOT_FOUND',
                `Activity template ${body.activityTemplateId} not found`,
              ),
            );
        }
      }

      const updates: Partial<typeof upcomingEvents.$inferInsert> = {};
      if (body.title !== undefined) {
        updates.title = body.title.trim();
      }
      if (body.eventDate !== undefined) {
        updates.eventDate = body.eventDate;
      }
      if (body.startTime !== undefined) {
        updates.startTime = body.startTime;
      }
      if (body.kind !== undefined) {
        updates.kind = body.kind;
      }
      if (body.activityTemplateId !== undefined) {
        updates.activityTemplateId = body.activityTemplateId;
      }
      if (body.status !== undefined) {
        updates.status = body.status;
      }
      if (body.notes !== undefined) {
        updates.notes = normalizeOptionalText(body.notes);
      }

      if (Object.keys(updates).length === 0) {
        return reply.status(200).send(serializeUpcomingEvent(existing));
      }

      const [updated] = await opts.db
        .update(upcomingEvents)
        .set(updates)
        .where(eq(upcomingEvents.id, id))
        .returning();

      return reply.status(200).send(serializeUpcomingEvent(updated!));
    },
  );

  typedApp.post(
    '/api/v1/events/:id/convert',
    {
      schema: {
        summary:
          'Atomically convert an upcoming event into a completed activity log with linked fatigue check-in(s)',
        tags: ['Events'],
        params: IdParamsSchema,
        body: ConvertUpcomingEventSchema,
        response: {
          201: ActivityLogMutationResponseSchema,
          400: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      try {
        const result = await convertUpcomingEventToActivity(opts.db, id, request.body);
        return reply.status(201).send(result);
      } catch (err) {
        if (err instanceof EventNotFoundError) {
          return reply.status(404).send(buildErrorEnvelope('NOT_FOUND', err.message));
        }
        if (err instanceof FatigueEntryNotFoundError) {
          return reply.status(404).send(buildErrorEnvelope('FATIGUE_ENTRY_NOT_FOUND', err.message));
        }
        if (err instanceof EventNotUpcomingError) {
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                err.currentStatus === 'converted'
                  ? 'EVENT_ALREADY_CONVERTED'
                  : 'EVENT_NOT_UPCOMING',
                err.message,
              ),
            );
        }
        if (isPgUniqueViolation(err, 'uq_activity_logs_source_event')) {
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'EVENT_ALREADY_CONVERTED',
                'This event has already been converted into an activity log',
              ),
            );
        }
        if (err instanceof InvalidCheckInOccurredAtError) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope('VALIDATION_ERROR', err.message, [
                { path: `${err.fieldPath}.occurredAt`, message: err.message },
              ]),
            );
        }
        if (err instanceof SameCheckInConflictError) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope('VALIDATION_ERROR', err.message, [
                { path: 'endFatigueCheckIn', message: err.message },
              ]),
            );
        }
        if (err instanceof InvalidConversionTimesError) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope('VALIDATION_ERROR', err.message, [
                { path: err.fieldPath, message: err.message },
              ]),
            );
        }
        throw err;
      }
    },
  );

  typedApp.delete(
    '/api/v1/events/:id',
    {
      schema: {
        summary: 'Delete an upcoming event',
        tags: ['Events'],
        params: IdParamsSchema,
        response: {
          204: z.null(),
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const deleted = await opts.db
        .delete(upcomingEvents)
        .where(eq(upcomingEvents.id, id))
        .returning({ id: upcomingEvents.id });

      if (deleted.length === 0) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Upcoming event ${id} not found`));
      }

      return reply.status(204).send(null);
    },
  );
};
