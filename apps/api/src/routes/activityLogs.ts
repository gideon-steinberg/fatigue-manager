import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  ActivityLogMutationResponseSchema,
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
  type ActivityCheckInInput,
  type TimeOfDay,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, activityTemplates } from '../db/schema.js';
import {
  FatigueEntryNotFoundError,
  InvalidCheckInOccurredAtError,
  SameCheckInConflictError,
  hydrateActivityLogs,
  resolveActivityCheckIn,
} from '../services/activityCheckIns.js';
import { buildErrorEnvelope, isPgUniqueViolation, normalizeOptionalText } from '../utils/errors.js';

export interface ActivityLogRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

function resolveFallbackOccurredAt(
  anchor: Date | null,
  entryDate: string,
  fallbackTod: TimeOfDay,
  input: ActivityCheckInInput,
  now: Date,
): Date | null {
  if (anchor !== null) {
    return anchor;
  }
  const effectiveTod = input.mode === 'new' && input.timeOfDay ? input.timeOfDay : fallbackTod;
  if (entryDate === getNzDateString(now) && effectiveTod === deriveTimeOfDay(now)) {
    return now;
  }
  return null;
}

class ActiveActivityExistsError extends Error {
  readonly active?: { id: string; activityName: string };

  constructor(active?: { id: string; activityName: string }) {
    super(
      active
        ? `Finish or discard "${active.activityName}" before starting another activity.`
        : 'Another activity is already in progress. Finish or discard it first.',
    );
    this.name = 'ActiveActivityExistsError';
    this.active = active;
  }
}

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
      const conditions: SQL[] = [];

      const effectiveStatus = status ?? 'completed';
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

      return { items: await hydrateActivityLogs(opts.db, rows) };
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

      if (!active) {
        return { activity: null };
      }

      const [hydrated] = await hydrateActivityLogs(opts.db, [active]);
      return { activity: hydrated ?? null };
    },
  );

  typedApp.post(
    '/api/v1/activity-logs',
    {
      schema: {
        summary: 'Log a completed activity directly with optional start and mandatory end check-in',
        tags: ['Activities'],
        body: CreateActivityLogSchema,
        response: {
          201: ActivityLogMutationResponseSchema,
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
      // Clearing activityTemplateId if user overrides expected outcome away from the template
      const effectiveTemplateId =
        template && body.kind !== undefined && body.kind !== template.kind
          ? null
          : (template?.id ?? null);

      const effectiveName = (body.activityName ?? template!.name).trim();
      const effectiveCategory =
        body.category !== undefined
          ? normalizeOptionalText(body.category)
          : (template?.category ?? null);

      const now = new Date();
      const startedAt = body.startedAt ? new Date(body.startedAt) : null;
      const endedAt = body.endedAt ? new Date(body.endedAt) : null;
      const effectiveTimesAreEstimated = body.timesAreEstimated ?? false;

      if (effectiveTimesAreEstimated && !startedAt) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              'timesAreEstimated can only be true when startedAt is provided',
              [{ path: 'timesAreEstimated', message: 'Requires startedAt to be set' }],
            ),
          );
      }

      const effectiveDuration =
        startedAt && endedAt ? computeDurationMinutes(startedAt, endedAt) : null;

      const effectiveDate =
        body.activityDate ?? (startedAt ? getNzDateString(startedAt) : getNzDateString(now));

      if (startedAt && getNzDateString(startedAt) !== effectiveDate) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              `startedAt must fall on activityDate (${effectiveDate}) in Pacific/Auckland time`,
              [{ path: 'startedAt', message: 'Activities crossing midnight are not supported' }],
            ),
          );
      }
      if (endedAt && getNzDateString(endedAt) !== effectiveDate) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              `endedAt must fall on activityDate (${effectiveDate}) in Pacific/Auckland time`,
              [{ path: 'endedAt', message: 'Activities crossing midnight are not supported' }],
            ),
          );
      }

      const effectiveTimeOfDay: TimeOfDay | null =
        body.timeOfDay !== undefined
          ? body.timeOfDay
          : startedAt
            ? deriveTimeOfDay(startedAt)
            : null;

      const startCheckInTod: TimeOfDay = startedAt
        ? deriveTimeOfDay(startedAt)
        : (effectiveTimeOfDay ?? deriveTimeOfDay(now));
      const endCheckInTod: TimeOfDay = endedAt
        ? deriveTimeOfDay(endedAt)
        : startedAt
          ? deriveTimeOfDay(startedAt)
          : (effectiveTimeOfDay ?? deriveTimeOfDay(now));

      try {
        const result = await opts.db.transaction(async (tx) => {
          const createdFatigueEntryIds: string[] = [];

          let startFatigueEntryId: string | null = null;
          if (body.startFatigueCheckIn) {
            const resolvedStart = await resolveActivityCheckIn(tx, body.startFatigueCheckIn, {
              entryDate: effectiveDate,
              timeOfDay: startCheckInTod,
              occurredAt: resolveFallbackOccurredAt(
                startedAt,
                effectiveDate,
                startCheckInTod,
                body.startFatigueCheckIn,
                now,
              ),
              fieldPath: 'startFatigueCheckIn',
            });
            startFatigueEntryId = resolvedStart.row.id;
            if (resolvedStart.created) {
              createdFatigueEntryIds.push(resolvedStart.row.id);
            }
          }

          const resolvedEnd = await resolveActivityCheckIn(tx, body.endFatigueCheckIn, {
            entryDate: effectiveDate,
            timeOfDay: endCheckInTod,
            occurredAt: resolveFallbackOccurredAt(
              endedAt ?? startedAt,
              effectiveDate,
              endCheckInTod,
              body.endFatigueCheckIn,
              now,
            ),
            fieldPath: 'endFatigueCheckIn',
          });
          const endFatigueEntryId = resolvedEnd.row.id;
          if (resolvedEnd.created) {
            createdFatigueEntryIds.push(resolvedEnd.row.id);
          }

          if (startFatigueEntryId !== null && startFatigueEntryId === endFatigueEntryId) {
            throw new SameCheckInConflictError();
          }

          const [inserted] = await tx
            .insert(activityLogs)
            .values({
              status: 'completed',
              activityDate: effectiveDate,
              startedAt,
              endedAt,
              timesAreEstimated: effectiveTimesAreEstimated,
              timeOfDay: effectiveTimeOfDay,
              activityTemplateId: effectiveTemplateId,
              activityName: effectiveName,
              kind: effectiveKind,
              category: effectiveCategory,
              startFatigueEntryId,
              endFatigueEntryId,
              durationMinutes: effectiveDuration,
              notes: normalizeOptionalText(body.notes),
            })
            .returning();

          const [hydrated] = await hydrateActivityLogs(tx, [inserted!]);
          return { activity: hydrated!, createdFatigueEntryIds };
        });

        return reply.status(201).send(result);
      } catch (err) {
        if (err instanceof FatigueEntryNotFoundError) {
          return reply.status(404).send(buildErrorEnvelope('FATIGUE_ENTRY_NOT_FOUND', err.message));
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
        throw err;
      }
    },
  );

  typedApp.post(
    '/api/v1/activity-logs/start',
    {
      schema: {
        summary: 'Start a new in-progress activity with optional starting fatigue check-in',
        tags: ['Activities'],
        body: StartActivityLogSchema,
        response: {
          201: ActivityLogMutationResponseSchema,
          400: ApiErrorEnvelopeSchema,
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
      const effectiveDate = getNzDateString(startedAt);
      const effectiveTimeOfDay = deriveTimeOfDay(startedAt);

      try {
        const result = await opts.db.transaction(async (tx) => {
          const [existingActive] = await tx
            .select({ id: activityLogs.id, activityName: activityLogs.activityName })
            .from(activityLogs)
            .where(eq(activityLogs.status, 'in_progress'))
            .limit(1);

          if (existingActive) {
            throw new ActiveActivityExistsError(existingActive);
          }

          const createdFatigueEntryIds: string[] = [];
          let startFatigueEntryId: string | null = null;

          if (body.startFatigueCheckIn) {
            const resolvedStart = await resolveActivityCheckIn(tx, body.startFatigueCheckIn, {
              entryDate: effectiveDate,
              timeOfDay: effectiveTimeOfDay,
              occurredAt: startedAt,
              fieldPath: 'startFatigueCheckIn',
            });
            startFatigueEntryId = resolvedStart.row.id;
            if (resolvedStart.created) {
              createdFatigueEntryIds.push(resolvedStart.row.id);
            }
          }

          const [inserted] = await tx
            .insert(activityLogs)
            .values({
              status: 'in_progress',
              activityDate: effectiveDate,
              startedAt,
              endedAt: null,
              timesAreEstimated: body.timesAreEstimated ?? false,
              timeOfDay: effectiveTimeOfDay,
              activityTemplateId: effectiveTemplateId,
              activityName: effectiveName,
              kind: effectiveKind,
              category: effectiveCategory,
              startFatigueEntryId,
              endFatigueEntryId: null,
              durationMinutes: null,
              notes: normalizeOptionalText(body.notes),
              sourceEventId: null,
            })
            .returning();

          const [hydrated] = await hydrateActivityLogs(tx, [inserted!]);
          return { activity: hydrated!, createdFatigueEntryIds };
        });

        return reply.status(201).send(result);
      } catch (err) {
        if (err instanceof FatigueEntryNotFoundError) {
          return reply.status(404).send(buildErrorEnvelope('FATIGUE_ENTRY_NOT_FOUND', err.message));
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
        if (err instanceof ActiveActivityExistsError) {
          return reply.status(409).send(
            buildErrorEnvelope(
              'ACTIVE_ACTIVITY_EXISTS',
              err.message,
              err.active
                ? [
                    {
                      path: 'activeActivity',
                      message: `${err.active.activityName} (${err.active.id})`,
                    },
                  ]
                : undefined,
            ),
          );
        }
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
        summary: 'Finish an in-progress activity with mandatory ending fatigue check-in',
        tags: ['Activities'],
        params: IdParamsSchema,
        body: FinishActivityLogSchema,
        response: {
          200: ActivityLogMutationResponseSchema,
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

      const effectiveActivityDate = body.activityDate ?? getNzDateString(effectiveStartedAt);
      if (getNzDateString(effectiveStartedAt) !== effectiveActivityDate) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              `startedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
              [{ path: 'startedAt', message: 'Activities crossing midnight are not supported' }],
            ),
          );
      }
      if (getNzDateString(effectiveEndedAt) !== effectiveActivityDate) {
        return reply
          .status(400)
          .send(
            buildErrorEnvelope(
              'VALIDATION_ERROR',
              `endedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
              [{ path: 'endedAt', message: 'Activities crossing midnight are not supported' }],
            ),
          );
      }

      const effectiveDuration = computeDurationMinutes(effectiveStartedAt, effectiveEndedAt);
      const effectiveTimeOfDay =
        body.timeOfDay !== undefined ? body.timeOfDay : deriveTimeOfDay(effectiveStartedAt);
      const effectiveTimesAreEstimated = body.timesAreEstimated ?? existing.timesAreEstimated;

      try {
        const result = await opts.db.transaction(async (tx) => {
          const createdFatigueEntryIds: string[] = [];

          let nextStartId = existing.startFatigueEntryId;
          if (body.startFatigueCheckIn === null) {
            nextStartId = null;
          } else if (body.startFatigueCheckIn !== undefined) {
            const resolvedStart = await resolveActivityCheckIn(tx, body.startFatigueCheckIn, {
              entryDate: effectiveActivityDate,
              timeOfDay: deriveTimeOfDay(effectiveStartedAt),
              occurredAt: effectiveStartedAt,
              fieldPath: 'startFatigueCheckIn',
            });
            nextStartId = resolvedStart.row.id;
            if (resolvedStart.created) {
              createdFatigueEntryIds.push(resolvedStart.row.id);
            }
          }

          const resolvedEnd = await resolveActivityCheckIn(tx, body.endFatigueCheckIn, {
            entryDate: effectiveActivityDate,
            timeOfDay: deriveTimeOfDay(effectiveEndedAt),
            occurredAt: effectiveEndedAt,
            fieldPath: 'endFatigueCheckIn',
          });
          const nextEndId = resolvedEnd.row.id;
          if (resolvedEnd.created) {
            createdFatigueEntryIds.push(resolvedEnd.row.id);
          }

          if (nextStartId !== null && nextStartId === nextEndId) {
            throw new SameCheckInConflictError();
          }

          const [updated] = await tx
            .update(activityLogs)
            .set({
              status: 'completed',
              activityDate: effectiveActivityDate,
              startedAt: effectiveStartedAt,
              endedAt: effectiveEndedAt,
              timesAreEstimated: effectiveTimesAreEstimated,
              timeOfDay: effectiveTimeOfDay,
              startFatigueEntryId: nextStartId,
              endFatigueEntryId: nextEndId,
              durationMinutes: effectiveDuration,
              category:
                body.category !== undefined
                  ? normalizeOptionalText(body.category)
                  : existing.category,
              notes: body.notes !== undefined ? normalizeOptionalText(body.notes) : existing.notes,
            })
            .where(eq(activityLogs.id, id))
            .returning();

          const [hydrated] = await hydrateActivityLogs(tx, [updated!]);
          return { activity: hydrated!, createdFatigueEntryIds };
        });

        return reply.status(200).send(result);
      } catch (err) {
        if (err instanceof FatigueEntryNotFoundError) {
          return reply.status(404).send(buildErrorEnvelope('FATIGUE_ENTRY_NOT_FOUND', err.message));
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
        throw err;
      }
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

      const now = new Date();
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

      let effectiveActivityDate = existing.activityDate;
      let effectiveTimeOfDay: TimeOfDay | null = (existing.timeOfDay as TimeOfDay | null) ?? null;
      let effectiveStartedAt = existing.startedAt;
      let effectiveEndedAt = existing.endedAt;

      if (existing.status === 'in_progress') {
        if (body.endFatigueCheckIn !== undefined || body.endedAt !== undefined) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                'Cannot set endFatigueCheckIn or endedAt on an in-progress activity; use POST /finish instead',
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
          effectiveStartedAt = newStartedAt;
          effectiveActivityDate = body.activityDate ?? getNzDateString(newStartedAt);
          if (getNzDateString(newStartedAt) !== effectiveActivityDate) {
            return reply.status(400).send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                `startedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
                [
                  {
                    path: 'startedAt',
                    message: 'Activities crossing midnight are not supported',
                  },
                ],
              ),
            );
          }
          effectiveTimeOfDay =
            body.timeOfDay !== undefined ? body.timeOfDay : deriveTimeOfDay(newStartedAt);
          updates.startedAt = newStartedAt;
          updates.activityDate = effectiveActivityDate;
          updates.timeOfDay = effectiveTimeOfDay;
        } else {
          if (body.activityDate !== undefined) {
            if (existing.startedAt && getNzDateString(existing.startedAt) !== body.activityDate) {
              return reply.status(400).send(
                buildErrorEnvelope(
                  'VALIDATION_ERROR',
                  `activityDate (${body.activityDate}) must match startedAt's Pacific/Auckland calendar date`,
                  [
                    {
                      path: 'activityDate',
                      message: 'Activities crossing midnight are not supported',
                    },
                  ],
                ),
              );
            }
            effectiveActivityDate = body.activityDate;
            updates.activityDate = body.activityDate;
          }
          if (body.timeOfDay !== undefined) {
            effectiveTimeOfDay = body.timeOfDay;
            updates.timeOfDay = body.timeOfDay;
          }
        }
        if (body.timesAreEstimated !== undefined) {
          updates.timesAreEstimated = body.timesAreEstimated;
        }
      } else {
        if (body.activityDate !== undefined) {
          effectiveActivityDate = body.activityDate;
          updates.activityDate = body.activityDate;
        }
        if (body.timeOfDay !== undefined) {
          effectiveTimeOfDay = body.timeOfDay;
          updates.timeOfDay = body.timeOfDay;
        }

        effectiveStartedAt =
          body.startedAt !== undefined
            ? body.startedAt
              ? new Date(body.startedAt)
              : null
            : existing.startedAt;
        effectiveEndedAt =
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

        if (
          body.activityDate !== undefined ||
          body.startedAt !== undefined ||
          body.endedAt !== undefined
        ) {
          if (effectiveStartedAt && getNzDateString(effectiveStartedAt) !== effectiveActivityDate) {
            return reply.status(400).send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                `startedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
                [
                  {
                    path: 'startedAt',
                    message: 'Activities crossing midnight are not supported',
                  },
                ],
              ),
            );
          }
          if (effectiveEndedAt && getNzDateString(effectiveEndedAt) !== effectiveActivityDate) {
            return reply
              .status(400)
              .send(
                buildErrorEnvelope(
                  'VALIDATION_ERROR',
                  `endedAt must fall on activityDate (${effectiveActivityDate}) in Pacific/Auckland time`,
                  [{ path: 'endedAt', message: 'Activities crossing midnight are not supported' }],
                ),
              );
          }
        }

        if (body.startedAt !== undefined) {
          updates.startedAt = effectiveStartedAt;
        }
        if (body.endedAt !== undefined) {
          updates.endedAt = effectiveEndedAt;
        }

        if (body.startedAt !== undefined || body.endedAt !== undefined) {
          updates.durationMinutes =
            effectiveStartedAt && effectiveEndedAt
              ? computeDurationMinutes(effectiveStartedAt, effectiveEndedAt)
              : null;
        }

        if (body.timesAreEstimated === true && !effectiveStartedAt) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                'timesAreEstimated can only be true when startedAt is provided',
                [{ path: 'timesAreEstimated', message: 'Requires startedAt to be set' }],
              ),
            );
        }
        if (body.timesAreEstimated !== undefined) {
          updates.timesAreEstimated = body.timesAreEstimated;
        } else if (!effectiveStartedAt && existing.timesAreEstimated) {
          updates.timesAreEstimated = false;
        }
      }

      const startFallbackTod: TimeOfDay = effectiveStartedAt
        ? deriveTimeOfDay(effectiveStartedAt)
        : (effectiveTimeOfDay ?? deriveTimeOfDay(now));
      const endFallbackTod: TimeOfDay = effectiveEndedAt
        ? deriveTimeOfDay(effectiveEndedAt)
        : effectiveStartedAt
          ? deriveTimeOfDay(effectiveStartedAt)
          : (effectiveTimeOfDay ?? deriveTimeOfDay(now));

      try {
        const hydrated = await opts.db.transaction(async (tx) => {
          let finalStartId = existing.startFatigueEntryId;
          let finalEndId = existing.endFatigueEntryId;

          if (body.startFatigueCheckIn === null) {
            finalStartId = null;
            updates.startFatigueEntryId = null;
          } else if (body.startFatigueCheckIn !== undefined) {
            const resolvedStart = await resolveActivityCheckIn(tx, body.startFatigueCheckIn, {
              entryDate: effectiveActivityDate,
              timeOfDay: startFallbackTod,
              occurredAt: resolveFallbackOccurredAt(
                effectiveStartedAt,
                effectiveActivityDate,
                startFallbackTod,
                body.startFatigueCheckIn,
                now,
              ),
              fieldPath: 'startFatigueCheckIn',
            });
            finalStartId = resolvedStart.row.id;
            updates.startFatigueEntryId = finalStartId;
          }

          if (body.endFatigueCheckIn !== undefined) {
            const resolvedEnd = await resolveActivityCheckIn(tx, body.endFatigueCheckIn, {
              entryDate: effectiveActivityDate,
              timeOfDay: endFallbackTod,
              occurredAt: resolveFallbackOccurredAt(
                effectiveEndedAt ?? effectiveStartedAt,
                effectiveActivityDate,
                endFallbackTod,
                body.endFatigueCheckIn,
                now,
              ),
              fieldPath: 'endFatigueCheckIn',
            });
            finalEndId = resolvedEnd.row.id;
            updates.endFatigueEntryId = finalEndId;
          }

          if (finalStartId !== null && finalEndId !== null && finalStartId === finalEndId) {
            throw new SameCheckInConflictError();
          }

          if (Object.keys(updates).length === 0) {
            const [unchanged] = await hydrateActivityLogs(tx, [existing]);
            return unchanged!;
          }

          const [updated] = await tx
            .update(activityLogs)
            .set(updates)
            .where(eq(activityLogs.id, id))
            .returning();

          const [hydratedRow] = await hydrateActivityLogs(tx, [updated!]);
          return hydratedRow!;
        });

        return reply.status(200).send(hydrated);
      } catch (err) {
        if (err instanceof FatigueEntryNotFoundError) {
          return reply.status(404).send(buildErrorEnvelope('FATIGUE_ENTRY_NOT_FOUND', err.message));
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
        throw err;
      }
    },
  );

  typedApp.delete(
    '/api/v1/activity-logs/:id',
    {
      schema: {
        summary:
          'Delete a completed activity log or discard an in-progress activity (preserves linked check-ins)',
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
