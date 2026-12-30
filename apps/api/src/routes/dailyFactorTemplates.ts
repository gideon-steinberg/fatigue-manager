import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ApiErrorEnvelopeSchema,
  CreateDailyFactorTemplateSchema,
  DailyFactorTemplateSchema,
  DailyFactorTemplatesResponseSchema,
  ListDailyFactorTemplatesQuerySchema,
  UpdateDailyFactorTemplateSchema,
  UuidSchema,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { dailyFactorTemplates } from '../db/schema.js';
import { serializeDailyFactorTemplate } from '../db/serializers.js';
import { buildErrorEnvelope, isPgUniqueViolation, normalizeOptionalText } from '../utils/errors.js';

export interface DailyFactorTemplateRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

export const dailyFactorTemplateRoutes: FastifyPluginAsync<
  DailyFactorTemplateRouteOptions
> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/daily-factor-templates',
    {
      schema: {
        summary: 'List reusable daily factor templates',
        tags: ['Daily Context'],
        querystring: ListDailyFactorTemplatesQuerySchema,
        response: {
          200: DailyFactorTemplatesResponseSchema,
        },
      },
    },
    async (request) => {
      const { includeArchived } = request.query;
      const rows = await opts.db
        .select()
        .from(dailyFactorTemplates)
        .where(includeArchived === 'true' ? undefined : isNull(dailyFactorTemplates.archivedAt))
        .orderBy(asc(sql`lower(${dailyFactorTemplates.name})`));

      return { items: rows.map(serializeDailyFactorTemplate) };
    },
  );

  typedApp.post(
    '/api/v1/daily-factor-templates',
    {
      schema: {
        summary: 'Create a reusable daily factor template',
        tags: ['Daily Context'],
        body: CreateDailyFactorTemplateSchema,
        response: {
          201: DailyFactorTemplateSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      try {
        const [inserted] = await opts.db
          .insert(dailyFactorTemplates)
          .values({
            name: body.name.trim(),
            category: normalizeOptionalText(body.category),
            notes: normalizeOptionalText(body.notes),
          })
          .returning();

        return reply.status(201).send(serializeDailyFactorTemplate(inserted!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_daily_factor_templates_active_name')) {
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'FACTOR_NAME_CONFLICT',
                `An active daily factor named "${body.name.trim()}" already exists`,
              ),
            );
        }
        throw err;
      }
    },
  );

  typedApp.patch(
    '/api/v1/daily-factor-templates/:id',
    {
      schema: {
        summary: 'Update a daily factor template (does not alter historical context entries)',
        tags: ['Daily Context'],
        params: IdParamsSchema,
        body: UpdateDailyFactorTemplateSchema,
        response: {
          200: DailyFactorTemplateSchema,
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
        .from(dailyFactorTemplates)
        .where(eq(dailyFactorTemplates.id, id));
      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Daily factor template ${id} not found`));
      }

      const updates: Partial<typeof dailyFactorTemplates.$inferInsert> = {};
      if (body.name !== undefined) {
        updates.name = body.name.trim();
      }
      if (body.category !== undefined) {
        updates.category = normalizeOptionalText(body.category);
      }
      if (body.notes !== undefined) {
        updates.notes = normalizeOptionalText(body.notes);
      }

      if (Object.keys(updates).length === 0) {
        return reply.status(200).send(serializeDailyFactorTemplate(existing));
      }

      try {
        const [updated] = await opts.db
          .update(dailyFactorTemplates)
          .set(updates)
          .where(eq(dailyFactorTemplates.id, id))
          .returning();

        return reply.status(200).send(serializeDailyFactorTemplate(updated!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_daily_factor_templates_active_name')) {
          const targetName = updates.name ?? existing.name;
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'FACTOR_NAME_CONFLICT',
                `An active daily factor named "${targetName}" already exists`,
              ),
            );
        }
        throw err;
      }
    },
  );

  typedApp.post(
    '/api/v1/daily-factor-templates/:id/archive',
    {
      schema: {
        summary: 'Soft-archive a daily factor template',
        tags: ['Daily Context'],
        params: IdParamsSchema,
        response: {
          200: DailyFactorTemplateSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const [updated] = await opts.db
        .update(dailyFactorTemplates)
        .set({ archivedAt: new Date() })
        .where(eq(dailyFactorTemplates.id, id))
        .returning();

      if (!updated) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Daily factor template ${id} not found`));
      }

      return reply.status(200).send(serializeDailyFactorTemplate(updated));
    },
  );

  typedApp.post(
    '/api/v1/daily-factor-templates/:id/restore',
    {
      schema: {
        summary: 'Restore a soft-archived daily factor template',
        tags: ['Daily Context'],
        params: IdParamsSchema,
        response: {
          200: DailyFactorTemplateSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const [existing] = await opts.db
        .select()
        .from(dailyFactorTemplates)
        .where(eq(dailyFactorTemplates.id, id));

      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Daily factor template ${id} not found`));
      }

      try {
        const [updated] = await opts.db
          .update(dailyFactorTemplates)
          .set({ archivedAt: null })
          .where(eq(dailyFactorTemplates.id, id))
          .returning();

        return reply.status(200).send(serializeDailyFactorTemplate(updated!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_daily_factor_templates_active_name')) {
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'FACTOR_NAME_CONFLICT',
                `Cannot restore "${existing.name}" because an active daily factor with that name already exists`,
              ),
            );
        }
        throw err;
      }
    },
  );
};
