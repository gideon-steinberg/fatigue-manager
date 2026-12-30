import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, asc, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  ApiErrorEnvelopeSchema,
  CopyDailyContextInputSchema,
  CopyDailyContextResponseSchema,
  CreateDailyContextEntrySchema,
  DailyContextEntriesResponseSchema,
  DailyContextEntrySchema,
  ListDailyContextQuerySchema,
  UpdateDailyContextEntrySchema,
  UuidSchema,
  addCalendarDays,
  getNzDateString,
  type DailyContextEntry,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { dailyContextEntries, dailyFactorTemplates } from '../db/schema.js';
import { serializeDailyContextEntry } from '../db/serializers.js';
import { buildErrorEnvelope, normalizeOptionalText } from '../utils/errors.js';

export interface DailyContextRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

export const dailyContextRoutes: FastifyPluginAsync<DailyContextRouteOptions> = async (
  app,
  opts,
) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/daily-context',
    {
      schema: {
        summary: 'List strictly single-day non-activity context entries',
        tags: ['Daily Context'],
        querystring: ListDailyContextQuerySchema,
        response: {
          200: DailyContextEntriesResponseSchema,
        },
      },
    },
    async (request) => {
      const { from, to, factorTemplateId } = request.query;
      const conditions: SQL[] = [];
      if (from) {
        conditions.push(gte(dailyContextEntries.entryDate, from));
      }
      if (to) {
        conditions.push(lte(dailyContextEntries.entryDate, to));
      }
      if (factorTemplateId) {
        conditions.push(eq(dailyContextEntries.factorTemplateId, factorTemplateId));
      }

      const rows = await opts.db
        .select()
        .from(dailyContextEntries)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(dailyContextEntries.entryDate), desc(dailyContextEntries.createdAt));

      return { items: rows.map(serializeDailyContextEntry) };
    },
  );

  typedApp.post(
    '/api/v1/daily-context',
    {
      schema: {
        summary: 'Create a single-day non-activity context entry',
        tags: ['Daily Context'],
        body: CreateDailyContextEntrySchema,
        response: {
          201: DailyContextEntrySchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      let template: typeof dailyFactorTemplates.$inferSelect | undefined;

      if (body.factorTemplateId) {
        const [found] = await opts.db
          .select()
          .from(dailyFactorTemplates)
          .where(eq(dailyFactorTemplates.id, body.factorTemplateId));
        if (!found) {
          return reply
            .status(404)
            .send(
              buildErrorEnvelope(
                'FACTOR_TEMPLATE_NOT_FOUND',
                `Daily factor template ${body.factorTemplateId} not found`,
              ),
            );
        }
        template = found;
      }

      const entryDate = body.entryDate ?? getNzDateString();
      const label = (body.label ?? template!.name).trim();

      const [inserted] = await opts.db
        .insert(dailyContextEntries)
        .values({
          entryDate,
          factorTemplateId: template?.id ?? null,
          label,
          notes: normalizeOptionalText(body.notes),
        })
        .returning();

      return reply.status(201).send(serializeDailyContextEntry(inserted!));
    },
  );

  typedApp.post(
    '/api/v1/daily-context/copy-from-previous-day',
    {
      schema: {
        summary:
          'Idempotently copy daily context entries from sourceDate (default targetDate - 1d) to targetDate (default today NZ)',
        tags: ['Daily Context'],
        body: CopyDailyContextInputSchema.optional(),
        response: {
          200: CopyDailyContextResponseSchema,
        },
      },
    },
    async (request) => {
      const body = request.body ?? {};
      const targetDate = body.targetDate ?? getNzDateString();
      const sourceDate = body.sourceDate ?? addCalendarDays(targetDate, -1);

      const result = await opts.db.transaction(async (tx) => {
        const sourceRows = await tx
          .select()
          .from(dailyContextEntries)
          .where(eq(dailyContextEntries.entryDate, sourceDate))
          .orderBy(asc(dailyContextEntries.createdAt));

        if (sourceRows.length === 0) {
          return { copied: [] as DailyContextEntry[], skippedCount: 0 };
        }

        const existingTargetRows = await tx
          .select()
          .from(dailyContextEntries)
          .where(eq(dailyContextEntries.entryDate, targetDate));

        const seenTemplateIds = new Set<string>();
        const seenLabels = new Set<string>();

        for (const row of existingTargetRows) {
          if (row.factorTemplateId) {
            seenTemplateIds.add(row.factorTemplateId);
          }
          seenLabels.add(row.label.trim().toLowerCase());
        }

        const copied: DailyContextEntry[] = [];
        let skippedCount = 0;

        for (const src of sourceRows) {
          const normalizedLabel = src.label.trim().toLowerCase();
          const alreadyPresent =
            (src.factorTemplateId !== null && seenTemplateIds.has(src.factorTemplateId)) ||
            seenLabels.has(normalizedLabel);

          if (alreadyPresent) {
            skippedCount += 1;
            continue;
          }

          const [inserted] = await tx
            .insert(dailyContextEntries)
            .values({
              entryDate: targetDate,
              factorTemplateId: src.factorTemplateId,
              label: src.label,
              notes: src.notes,
            })
            .returning();

          if (src.factorTemplateId) {
            seenTemplateIds.add(src.factorTemplateId);
          }
          seenLabels.add(normalizedLabel);
          copied.push(serializeDailyContextEntry(inserted!));
        }

        return { copied, skippedCount };
      });

      return result;
    },
  );

  typedApp.patch(
    '/api/v1/daily-context/:id',
    {
      schema: {
        summary: 'Update an existing daily context entry',
        tags: ['Daily Context'],
        params: IdParamsSchema,
        body: UpdateDailyContextEntrySchema,
        response: {
          200: DailyContextEntrySchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const body = request.body;

      const [existing] = await opts.db
        .select()
        .from(dailyContextEntries)
        .where(eq(dailyContextEntries.id, id));
      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Daily context entry ${id} not found`));
      }

      const updates: Partial<typeof dailyContextEntries.$inferInsert> = {};
      if (body.entryDate !== undefined) {
        updates.entryDate = body.entryDate;
      }
      if (body.label !== undefined) {
        updates.label = body.label.trim();
      }
      if (body.notes !== undefined) {
        updates.notes = normalizeOptionalText(body.notes);
      }

      if (Object.keys(updates).length === 0) {
        return reply.status(200).send(serializeDailyContextEntry(existing));
      }

      const [updated] = await opts.db
        .update(dailyContextEntries)
        .set(updates)
        .where(eq(dailyContextEntries.id, id))
        .returning();

      return reply.status(200).send(serializeDailyContextEntry(updated!));
    },
  );

  typedApp.delete(
    '/api/v1/daily-context/:id',
    {
      schema: {
        summary: 'Delete a daily context entry',
        tags: ['Daily Context'],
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
        .delete(dailyContextEntries)
        .where(eq(dailyContextEntries.id, id))
        .returning({ id: dailyContextEntries.id });

      if (deleted.length === 0) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Daily context entry ${id} not found`));
      }

      return reply.status(204).send(null);
    },
  );
};
