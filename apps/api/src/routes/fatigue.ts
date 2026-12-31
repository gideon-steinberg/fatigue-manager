import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  ApiErrorEnvelopeSchema,
  CreateFatigueEntrySchema,
  FatigueEntriesResponseSchema,
  FatigueEntrySchema,
  ListFatigueEntriesQuerySchema,
  UpdateFatigueEntrySchema,
  UuidSchema,
  deriveTimeOfDay,
  getNzDateString,
  type TimeOfDay,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityLogs, fatigueEntries } from '../db/schema.js';
import { serializeFatigueEntry } from '../db/serializers.js';
import { fetchLinkedActivitiesByFatigueIds } from '../services/activityCheckIns.js';
import {
  buildErrorEnvelope,
  isPgForeignKeyViolation,
  normalizeOptionalText,
} from '../utils/errors.js';

export interface FatigueRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

function formatLinkedEndConflictMessage(
  linked: Array<{ id: string; activityName: string }>,
): string {
  if (linked.length === 1) {
    return `Cannot delete this check-in because it is the ending check-in for "${linked[0]!.activityName}". Edit or delete the activity first.`;
  }
  const names = linked.map((a) => `"${a.activityName}"`).join(', ');
  return `Cannot delete this check-in because it is the ending check-in for ${linked.length} activities (${names}). Edit or delete those activities first.`;
}

export const fatigueRoutes: FastifyPluginAsync<FatigueRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/fatigue-entries',
    {
      schema: {
        summary: 'List fatigue check-ins with linked activity references',
        tags: ['Fatigue'],
        querystring: ListFatigueEntriesQuerySchema,
        response: {
          200: FatigueEntriesResponseSchema,
        },
      },
    },
    async (request) => {
      const { from, to, crashOnly } = request.query;
      const conditions: SQL[] = [];
      if (from) {
        conditions.push(gte(fatigueEntries.entryDate, from));
      }
      if (to) {
        conditions.push(lte(fatigueEntries.entryDate, to));
      }
      if (crashOnly === 'true') {
        conditions.push(eq(fatigueEntries.isCrashFlare, true));
      }

      const rows = await opts.db
        .select()
        .from(fatigueEntries)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          desc(fatigueEntries.entryDate),
          sql`${fatigueEntries.occurredAt} DESC NULLS LAST`,
          desc(fatigueEntries.recordedAt),
        );

      const linkedMap = await fetchLinkedActivitiesByFatigueIds(
        opts.db,
        rows.map((r) => r.id),
      );

      return {
        items: rows.map((row) => serializeFatigueEntry(row, linkedMap.get(row.id) ?? [])),
      };
    },
  );

  typedApp.post(
    '/api/v1/fatigue-entries',
    {
      schema: {
        summary: 'Create a standalone fatigue check-in',
        tags: ['Fatigue'],
        body: CreateFatigueEntrySchema,
        response: {
          201: FatigueEntrySchema,
          400: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const now = new Date();
      const todayNz = getNzDateString(now);
      const nowTod = deriveTimeOfDay(now);

      let entryDate: string;
      let occurredAt: Date | null;
      let timeOfDay: TimeOfDay;

      if (body.occurredAt !== undefined && body.occurredAt !== null) {
        const parsed = new Date(body.occurredAt);
        const occurredDateNz = getNzDateString(parsed);
        entryDate = body.entryDate ?? occurredDateNz;
        if (occurredDateNz !== entryDate) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                `occurredAt must fall on entryDate (${entryDate}) in Pacific/Auckland time`,
                [{ path: 'occurredAt', message: 'Check-in timestamp must match entryDate' }],
              ),
            );
        }
        occurredAt = parsed;
        timeOfDay = body.timeOfDay ?? deriveTimeOfDay(parsed);
      } else {
        entryDate = body.entryDate ?? todayNz;
        timeOfDay = body.timeOfDay ?? nowTod;
        if (body.occurredAt === null) {
          occurredAt = null;
        } else {
          occurredAt = entryDate === todayNz && timeOfDay === nowTod ? now : null;
        }
      }

      const [inserted] = await opts.db
        .insert(fatigueEntries)
        .values({
          entryDate,
          occurredAt,
          timeOfDay,
          fatigueLevel: body.fatigueLevel,
          isCrashFlare: body.isCrashFlare ?? false,
          notes: normalizeOptionalText(body.notes),
        })
        .returning();

      return reply.status(201).send(serializeFatigueEntry(inserted!, []));
    },
  );

  typedApp.patch(
    '/api/v1/fatigue-entries/:id',
    {
      schema: {
        summary: 'Update an existing fatigue check-in (preserves recordedAt audit timestamp)',
        tags: ['Fatigue'],
        params: IdParamsSchema,
        body: UpdateFatigueEntrySchema,
        response: {
          200: FatigueEntrySchema,
          400: ApiErrorEnvelopeSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body;

      const [existing] = await opts.db
        .select()
        .from(fatigueEntries)
        .where(eq(fatigueEntries.id, id));
      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Fatigue entry ${id} not found`));
      }

      const effectiveEntryDate = body.entryDate ?? existing.entryDate;
      const updates: Partial<typeof fatigueEntries.$inferInsert> = {};
      if (body.entryDate !== undefined) {
        updates.entryDate = body.entryDate;
      }
      if (body.occurredAt === null) {
        updates.occurredAt = null;
      } else if (body.occurredAt !== undefined) {
        const parsed = new Date(body.occurredAt);
        if (getNzDateString(parsed) !== effectiveEntryDate) {
          return reply
            .status(400)
            .send(
              buildErrorEnvelope(
                'VALIDATION_ERROR',
                `occurredAt must fall on entryDate (${effectiveEntryDate}) in Pacific/Auckland time`,
                [{ path: 'occurredAt', message: 'Check-in timestamp must match entryDate' }],
              ),
            );
        }
        updates.occurredAt = parsed;
      } else if (
        body.entryDate !== undefined &&
        existing.occurredAt !== null &&
        getNzDateString(existing.occurredAt) !== effectiveEntryDate
      ) {
        updates.occurredAt = null;
      }
      if (body.timeOfDay !== undefined) {
        updates.timeOfDay = body.timeOfDay;
      }
      if (body.fatigueLevel !== undefined) {
        updates.fatigueLevel = body.fatigueLevel;
      }
      if (body.isCrashFlare !== undefined) {
        updates.isCrashFlare = body.isCrashFlare;
      }
      if (body.notes !== undefined) {
        updates.notes = normalizeOptionalText(body.notes);
      }

      const finalRow =
        Object.keys(updates).length === 0
          ? existing
          : (
              await opts.db
                .update(fatigueEntries)
                .set(updates)
                .where(eq(fatigueEntries.id, id))
                .returning()
            )[0]!;

      const linkedMap = await fetchLinkedActivitiesByFatigueIds(opts.db, [id]);
      return reply.status(200).send(serializeFatigueEntry(finalRow, linkedMap.get(id) ?? []));
    },
  );

  typedApp.delete(
    '/api/v1/fatigue-entries/:id',
    {
      schema: {
        summary: 'Delete a fatigue check-in (blocked if linked as an activity ending check-in)',
        tags: ['Fatigue'],
        params: IdParamsSchema,
        response: {
          204: z.null(),
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;

      const linkedAsEnd = await opts.db
        .select({
          id: activityLogs.id,
          activityName: activityLogs.activityName,
        })
        .from(activityLogs)
        .where(eq(activityLogs.endFatigueEntryId, id))
        .orderBy(desc(activityLogs.activityDate), desc(activityLogs.createdAt));

      if (linkedAsEnd.length > 0) {
        return reply.status(409).send(
          buildErrorEnvelope(
            'FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END',
            formatLinkedEndConflictMessage(linkedAsEnd),
            linkedAsEnd.map((a) => ({
              path: 'linkedActivity',
              message: `${a.activityName} (${a.id})`,
            })),
          ),
        );
      }

      try {
        const deleted = await opts.db
          .delete(fatigueEntries)
          .where(eq(fatigueEntries.id, id))
          .returning({ id: fatigueEntries.id });

        if (deleted.length === 0) {
          return reply
            .status(404)
            .send(buildErrorEnvelope('NOT_FOUND', `Fatigue entry ${id} not found`));
        }

        return reply.status(204).send(null);
      } catch (err) {
        if (isPgForeignKeyViolation(err)) {
          const concurrentLinked = await opts.db
            .select({
              id: activityLogs.id,
              activityName: activityLogs.activityName,
            })
            .from(activityLogs)
            .where(eq(activityLogs.endFatigueEntryId, id));

          return reply.status(409).send(
            buildErrorEnvelope(
              'FATIGUE_ENTRY_LINKED_AS_ACTIVITY_END',
              concurrentLinked.length > 0
                ? formatLinkedEndConflictMessage(concurrentLinked)
                : 'Cannot delete this check-in because it is linked as an activity ending check-in. Edit or delete the activity first.',
              concurrentLinked.map((a) => ({
                path: 'linkedActivity',
                message: `${a.activityName} (${a.id})`,
              })),
            ),
          );
        }
        throw err;
      }
    },
  );
};
