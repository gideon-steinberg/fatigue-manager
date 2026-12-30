import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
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
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { fatigueEntries } from '../db/schema.js';
import { serializeFatigueEntry } from '../db/serializers.js';
import { buildErrorEnvelope, normalizeOptionalText } from '../utils/errors.js';

export interface FatigueRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

export const fatigueRoutes: FastifyPluginAsync<FatigueRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/fatigue-entries',
    {
      schema: {
        summary: 'List fatigue check-ins',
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
        .orderBy(desc(fatigueEntries.entryDate), desc(fatigueEntries.recordedAt));

      return { items: rows.map(serializeFatigueEntry) };
    },
  );

  typedApp.post(
    '/api/v1/fatigue-entries',
    {
      schema: {
        summary: 'Create a fatigue check-in',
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
      const entryDate = body.entryDate ?? getNzDateString(now);
      const timeOfDay = body.timeOfDay ?? deriveTimeOfDay(now);

      const [inserted] = await opts.db
        .insert(fatigueEntries)
        .values({
          entryDate,
          timeOfDay,
          fatigueLevel: body.fatigueLevel,
          isCrashFlare: body.isCrashFlare ?? false,
          notes: normalizeOptionalText(body.notes),
        })
        .returning();

      return reply.status(201).send(serializeFatigueEntry(inserted!));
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

      const updates: Partial<typeof fatigueEntries.$inferInsert> = {};
      if (body.entryDate !== undefined) {
        updates.entryDate = body.entryDate;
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

      if (Object.keys(updates).length === 0) {
        return reply.status(200).send(serializeFatigueEntry(existing));
      }

      const [updated] = await opts.db
        .update(fatigueEntries)
        .set(updates)
        .where(eq(fatigueEntries.id, id))
        .returning();

      return reply.status(200).send(serializeFatigueEntry(updated!));
    },
  );

  typedApp.delete(
    '/api/v1/fatigue-entries/:id',
    {
      schema: {
        summary: 'Delete a fatigue check-in',
        tags: ['Fatigue'],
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
        .delete(fatigueEntries)
        .where(eq(fatigueEntries.id, id))
        .returning({ id: fatigueEntries.id });

      if (deleted.length === 0) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Fatigue entry ${id} not found`));
      }

      return reply.status(204).send(null);
    },
  );
};
