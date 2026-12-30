import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  ActivityLogSchema,
  ActivityLogsResponseSchema,
  ApiErrorEnvelopeSchema,
  CreateActivityLogSchema,
  FinishActivityLogSchema,
  InProgressActivityResponseSchema,
  ListActivityLogsQuerySchema,
  StartActivityLogSchema,
  UpdateActivityLogSchema,
  UuidSchema,
  computeDurationMinutes,
  deriveTimeOfDay,
  getNzDateString,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, activityTemplates } from '../db/schema.js';
import { serializeActivityLog } from '../db/serializers.js';
import { buildErrorEnvelope, isPgUniqueViolation, normalizeOptionalText } from '../utils/errors.js';

export interface ActivityLogRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

export const activityLogRoutes: FastifyPluginAsync<ActivityLogRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/activity-logs',
    {
      schema: {
        summary: 'List logged activities (defaults to completed)',
        tags: ['Activities'],
        querystring: ListActivityLogsQuerySchema,
        response: {
          200: ActivityLogsResponseSchema,
        },
      },
    },
    async (request) => {
      const { from, to, kind, category, templateId, status } = request.query;
      const effectiveStatus = status ?? 'completed';
      const conditions: SQL[] = [];

      if (effectiveStatus !== 'all') {
        conditions.push(eq(activityLogs.status, effectiveStatus));
      }
      if (from) {
        conditions.push(gte(activityLogs.activityDate, from));
      }
      if (to) {
        conditions.push(lte(activityLogs.activityDate, to));
      }
      if (kind) {
        conditions.push(eq(activityLogs.kind, kind));
      }
      if (category) {
        conditions.push(eq(activityLogs.category, category));
      }
      if (templateId) {
        conditions.push(eq(activityLogs.activityTemplateId, templateId));
      }

      const rows = await opts.db
        .select()
        .from(activityLogs)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          desc(activityLogs.activityDate),
          sql`${activityLogs.startedAt} DESC NULLS LAST`,
          desc(activityLogs.createdAt),
        );

      return { items: rows.map(serializeActivityLog) };
    },
  );

  typedApp.get(
    '/api/v1/activity-logs/in-progress',
    {
      schema: {
        summary: 'Get the single currently in-progress activity, or null',
        tags: ['Activities'],
        response: {
          200: InProgressActivityResponseSchema,
        },
      },
    },
    async () => {
      const [active] = await opts.db
        .select()
        .from(activityLogs)
        .where(eq(activityLogs.status, 'in_progress'))
        .limit(1);

      return { activity: active ? serializeActivityLog(active) : null };
    },
  );

  typedApp.post(
    '/api/v1/activity-logs',
    {
      schema: {
        summary: 'Log a completed activity directly in one step',
        tags: ['Activities'],
        body: CreateActivityLogSchema,
        response: {
          201: ActivityLogSchema,
          400: ApiErrorEnvelopeSchema,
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

      const effectiveKind = body.kind ?? template!.kind;
      // Clearing activityTemplateId if user flips polarity away from the template prevents cross-polarity grouping
      const effectiveTemplateId =
        template && body.kind !== undefined && body.kind !== template.kind
          ? null
          : (template?.id ?? null);

      const effectiveName = (body.activityName ?? template!.name).trim();
      const effectiveCategory =
        body.category !== undefined
          ? normalizeOptionalText(body.category)
          : (template?.category ?? null);

      const effectiveImpact = body.impactLevel ?? template?.defaultImpact ?? null;
      if (effectiveImpact === null) {
        return reply.status(400).send(
          buildErrorEnvelope('VALIDATION_ERROR', 'impactLevel is required for completed logs', [
            {
              path: 'impactLevel',
              message: 'Select an impact level (1-5) because the template has no default impact',
            },
          ]),
        );
      }

      const startedAt = body.startedAt ? new Date(body.startedAt) : null;
      const endedAt = body.endedAt ? new Date(body.endedAt) : null;

      let effectiveDuration: number | null;
      if (body.durationMinutes !== undefined) {
        effectiveDuration = body.durationMinutes;
      } else if (startedAt && endedAt) {
        effectiveDuration = computeDurationMinutes(startedAt, endedAt);
      } else {
        effectiveDuration = template?.defaultDurationMinutes ?? null;
      }

      const effectiveDate =
        body.activityDate ?? (startedAt ? getNzDateString(startedAt) : getNzDateString());
      const effectiveTimeOfDay =
        body.timeOfDay !== undefined
          ? body.timeOfDay
          : startedAt
            ? deriveTimeOfDay(startedAt)
            : null;

      const [inserted] = await opts.db
        .insert(activityLogs)
        .values({
          status: 'completed',
          activityDate: effectiveDate,
          startedAt,
          endedAt,
          timeOfDay: effectiveTimeOfDay,
          activityTemplateId: effectiveTemplateId,
          activityName: effectiveName,
          kind: effectiveKind,
          category: effectiveCategory,
          impactLevel: effectiveImpact,
          durationMinutes: effectiveDuration,
          notes: normalizeOptionalText(body.notes),
        })
        .returning();

      return reply.status(201).send(serializeActivityLog(inserted!));
    },
  );

  typedApp.post(
    '/api/v1/activity-logs/start',
    {
      schema: {
        summary: 'Start a new in-progress activity (single active limit enforced)',
        tags: ['Activities'],
        body: StartActivityLogSchema,
        response: {
          201: ActivityLogSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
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

      const effectiveKind = body.kind ?? template!.kind;
      const effectiveTemplateId =
        template && body.kind !== undefined && body.kind !== template.kind
          ? null
          : (template?.id ?? null);
      const effectiveName = (body.activityName ?? template!.name).trim();
      const effectiveCategory =
        body.category !== undefined
          ? normalizeOptionalText(body.category)
          : (template?.category ?? null);
      const startedAt = body.startedAt ? new Date(body.startedAt) : new Date();

      try {
        const [inserted] = await opts.db
          .insert(activityLogs)
          .values({
            status: 'in_progress',
            activityDate: getNzDateString(startedAt),
            startedAt,
            endedAt: null,
            timeOfDay: deriveTimeOfDay(startedAt),
            activityTemplateId: effectiveTemplateId,
            activityName: effectiveName,
            kind: effectiveKind,
            category: effectiveCategory,
            impactLevel: null,
            durationMinutes: null,
            notes: normalizeOptionalText(body.notes),
            sourceEventId: null,
          })
          .returning();

        return reply.status(201).send(serializeActivityLog(inserted!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_activity_logs_single_in_progress')) {
          const [active] = await opts.db
            .select()
            .from(activityLogs)
            .where(eq(activityLogs.status, 'in_progress'))
            .limit(1);

          return reply.status(409).send(
            buildErrorEnvelope(
              'ACTIVE_ACTIVITY_EXISTS',
              active
                ? `Finish or discard "${active.activityName}" before starting another activity.`
                : 'Another activity is already in progress. Finish or discard it first.',
              active
                ? [
                    {
                      path: 'activeActivity',
                      message: `${active.activityName} (${active.id})`,
                    },
                  ]
                : undefined,
            ),
          );
        }
        throw err;
      }
    },
  );

  typedApp.post(
    '/api/v1/activity-logs/:id/finish',
    {
      schema: {
        summary: 'Finish an in-progress activity with actual impact and end time',
        tags: ['Activities'],
        params: IdParamsSchema,
        body: FinishActivityLogSchema,
        response: {
          200: ActivityLogSchema,
          400: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body;

      const [existing] = await opts.db.select().from(activityLogs).where(eq(activityLogs.id, id));
      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Activity log ${id} not found`));
      }
      if (existing.status !== 'in_progress') {
        return reply
          .status(409)
          .send(
            buildErrorEnvelope(
              'ACTIVITY_ALREADY_COMPLETED',
              'This activity has already been finished',
            ),
          );
      }

      const effectiveStartedAt = body.startedAt ? new Date(body.startedAt) : existing.startedAt!;
      const effectiveEndedAt = body.endedAt ? new Date(body.endedAt) : new Date();

      if (effectiveEndedAt.getTime() < effectiveStartedAt.getTime()) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              'endedAt must be greater than or equal to startedAt',
              [{ path: 'endedAt', message: 'End time cannot be earlier than start time' }],
            ),
          );
      }

      const effectiveDuration =
        body.durationMinutes !== undefined
          ? body.durationMinutes
          : computeDurationMinutes(effectiveStartedAt, effectiveEndedAt);

      const effectiveActivityDate = body.activityDate ?? getNzDateString(effectiveStartedAt);
      const effectiveTimeOfDay =
        body.timeOfDay !== undefined ? body.timeOfDay : deriveTimeOfDay(effectiveStartedAt);

      const [updated] = await opts.db
        .update(activityLogs)
        .set({
          status: 'completed',
          activityDate: effectiveActivityDate,
          startedAt: effectiveStartedAt,
          endedAt: effectiveEndedAt,
          timeOfDay: effectiveTimeOfDay,
          impactLevel: body.impactLevel,
          durationMinutes: effectiveDuration,
          category:
            body.category !== undefined ? normalizeOptionalText(body.category) : existing.category,
          notes: body.notes !== undefined ? normalizeOptionalText(body.notes) : existing.notes,
        })
        .where(eq(activityLogs.id, id))
        .returning();

      return reply.status(200).send(serializeActivityLog(updated!));
    },
  );

  typedApp.patch(
    '/api/v1/activity-logs/:id',
    {
      schema: {
        summary: 'Update a completed or in-progress activity log',
        tags: ['Activities'],
        params: IdParamsSchema,
        body: UpdateActivityLogSchema,
        response: {
          200: ActivityLogSchema,
          400: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body;

      const [existing] = await opts.db.select().from(activityLogs).where(eq(activityLogs.id, id));
      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Activity log ${id} not found`));
      }

      const updates: Partial<typeof activityLogs.$inferInsert> = {};

      if (body.activityName !== undefined) {
        updates.activityName = body.activityName.trim();
      }
      if (body.kind !== undefined) {
        updates.kind = body.kind;
        if (existing.activityTemplateId !== null && body.kind !== existing.kind) {
          updates.activityTemplateId = null;
        }
      }
      if (body.category !== undefined) {
        updates.category = normalizeOptionalText(body.category);
      }
      if (body.notes !== undefined) {
        updates.notes = normalizeOptionalText(body.notes);
      }

      if (existing.status === 'in_progress') {
        if (
          body.impactLevel !== undefined ||
          body.endedAt !== undefined ||
          body.durationMinutes !== undefined
        ) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                'Cannot set impactLevel, endedAt, or durationMinutes on an in-progress activity; use POST /finish instead',
              ),
            );
        }
        if (body.startedAt === null) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                'startedAt cannot be cleared on an in-progress activity',
                [{ path: 'startedAt', message: 'startedAt is required while in progress' }],
              ),
            );
        }
        if (body.startedAt !== undefined) {
          const newStartedAt = new Date(body.startedAt);
          updates.startedAt = newStartedAt;
          updates.activityDate = body.activityDate ?? getNzDateString(newStartedAt);
          updates.timeOfDay =
            body.timeOfDay !== undefined ? body.timeOfDay : deriveTimeOfDay(newStartedAt);
        } else {
          if (body.activityDate !== undefined) {
            updates.activityDate = body.activityDate;
          }
          if (body.timeOfDay !== undefined) {
            updates.timeOfDay = body.timeOfDay;
          }
        }
      } else {
        if (body.activityDate !== undefined) {
          updates.activityDate = body.activityDate;
        }
        if (body.timeOfDay !== undefined) {
          updates.timeOfDay = body.timeOfDay;
        }
        if (body.impactLevel !== undefined) {
          updates.impactLevel = body.impactLevel;
        }

        const effectiveStartedAt =
          body.startedAt !== undefined
            ? body.startedAt
              ? new Date(body.startedAt)
              : null
            : existing.startedAt;
        const effectiveEndedAt =
          body.endedAt !== undefined
            ? body.endedAt
              ? new Date(body.endedAt)
              : null
            : existing.endedAt;

        if (effectiveEndedAt && !effectiveStartedAt) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope('VALIDATION_ERROR', 'endedAt requires startedAt to also be set', [
                { path: 'endedAt', message: 'endedAt cannot be set without startedAt' },
              ]),
            );
        }
        if (
          effectiveStartedAt &&
          effectiveEndedAt &&
          effectiveEndedAt.getTime() < effectiveStartedAt.getTime()
        ) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                'endedAt must be greater than or equal to startedAt',
                [{ path: 'endedAt', message: 'End time cannot be earlier than start time' }],
              ),
            );
        }

        if (body.startedAt !== undefined) {
          updates.startedAt = effectiveStartedAt;
        }
        if (body.endedAt !== undefined) {
          updates.endedAt = effectiveEndedAt;
        }

        if (body.durationMinutes !== undefined) {
          updates.durationMinutes = body.durationMinutes;
        } else if (
          (body.startedAt !== undefined || body.endedAt !== undefined) &&
          effectiveStartedAt &&
          effectiveEndedAt
        ) {
          updates.durationMinutes = computeDurationMinutes(effectiveStartedAt, effectiveEndedAt);
        }
      }

      if (Object.keys(updates).length === 0) {
        return reply.status(200).send(serializeActivityLog(existing));
      }

      const [updated] = await opts.db
        .update(activityLogs)
        .set(updates)
        .where(eq(activityLogs.id, id))
        .returning();

      return reply.status(200).send(serializeActivityLog(updated!));
    },
  );

  typedApp.delete(
    '/api/v1/activity-logs/:id',
    {
      schema: {
        summary: 'Delete a completed activity log or discard an in-progress activity',
        tags: ['Activities'],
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
        .delete(activityLogs)
        .where(eq(activityLogs.id, id))
        .returning({ id: activityLogs.id });

      if (deleted.length === 0) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Activity log ${id} not found`));
      }

      return reply.status(204).send(null);
    },
  );
};
