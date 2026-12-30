import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  ActivityTemplateSchema,
  ActivityTemplatesResponseSchema,
  ApiErrorEnvelopeSchema,
  CreateActivityTemplateSchema,
  ListActivityTemplatesQuerySchema,
  UpdateActivityTemplateSchema,
  UuidSchema,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { activityTemplates } from '../db/schema.js';
import { serializeActivityTemplate } from '../db/serializers.js';
import { buildErrorEnvelope, isPgUniqueViolation, normalizeOptionalText } from '../utils/errors.js';

export interface ActivityTemplateRouteOptions {
  db: DbClient['db'];
}

const IdParamsSchema = z.object({ id: UuidSchema });

export const activityTemplateRoutes: FastifyPluginAsync<ActivityTemplateRouteOptions> = async (
  app,
  opts,
) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/activity-templates',
    {
      schema: {
        summary: 'List reusable activity templates',
        tags: ['Activity Library'],
        querystring: ListActivityTemplatesQuerySchema,
        response: {
          200: ActivityTemplatesResponseSchema,
        },
      },
    },
    async (request) => {
      const { kind, includeArchived } = request.query;
      const conditions: SQL[] = [];
      if (kind) {
        conditions.push(eq(activityTemplates.kind, kind));
      }
      if (includeArchived !== 'true') {
        conditions.push(isNull(activityTemplates.archivedAt));
      }

      const rows = await opts.db
        .select()
        .from(activityTemplates)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(sql`lower(${activityTemplates.name})`));

      return { items: rows.map(serializeActivityTemplate) };
    },
  );

  typedApp.post(
    '/api/v1/activity-templates',
    {
      schema: {
        summary: 'Create a reusable draining or restorative activity template',
        tags: ['Activity Library'],
        body: CreateActivityTemplateSchema,
        response: {
          201: ActivityTemplateSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      try {
        const [inserted] = await opts.db
          .insert(activityTemplates)
          .values({
            name: body.name.trim(),
            kind: body.kind,
            defaultImpact: body.defaultImpact ?? null,
            category: normalizeOptionalText(body.category),
            defaultDurationMinutes: body.defaultDurationMinutes ?? null,
            notes: normalizeOptionalText(body.notes),
          })
          .returning();

        return reply.status(201).send(serializeActivityTemplate(inserted!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_activity_templates_active_name')) {
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'TEMPLATE_NAME_CONFLICT',
                `An active ${body.kind} activity template named "${body.name.trim()}" already exists`,
              ),
            );
        }
        throw err;
      }
    },
  );

  typedApp.patch(
    '/api/v1/activity-templates/:id',
    {
      schema: {
        summary: 'Update an activity template (does not alter historical logs)',
        tags: ['Activity Library'],
        params: IdParamsSchema,
        body: UpdateActivityTemplateSchema,
        response: {
          200: ActivityTemplateSchema,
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
        .from(activityTemplates)
        .where(eq(activityTemplates.id, id));
      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Activity template ${id} not found`));
      }

      const updates: Partial<typeof activityTemplates.$inferInsert> = {};
      if (body.name !== undefined) {
        updates.name = body.name.trim();
      }
      if (body.kind !== undefined) {
        updates.kind = body.kind;
      }
      if (body.defaultImpact !== undefined) {
        updates.defaultImpact = body.defaultImpact;
      }
      if (body.category !== undefined) {
        updates.category = normalizeOptionalText(body.category);
      }
      if (body.defaultDurationMinutes !== undefined) {
        updates.defaultDurationMinutes = body.defaultDurationMinutes;
      }
      if (body.notes !== undefined) {
        updates.notes = normalizeOptionalText(body.notes);
      }

      if (Object.keys(updates).length === 0) {
        return reply.status(200).send(serializeActivityTemplate(existing));
      }

      try {
        const [updated] = await opts.db
          .update(activityTemplates)
          .set(updates)
          .where(eq(activityTemplates.id, id))
          .returning();

        return reply.status(200).send(serializeActivityTemplate(updated!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_activity_templates_active_name')) {
          const targetName = updates.name ?? existing.name;
          const targetKind = updates.kind ?? existing.kind;
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'TEMPLATE_NAME_CONFLICT',
                `An active ${targetKind} activity template named "${targetName}" already exists`,
              ),
            );
        }
        throw err;
      }
    },
  );

  typedApp.post(
    '/api/v1/activity-templates/:id/archive',
    {
      schema: {
        summary: 'Soft-archive an activity template',
        tags: ['Activity Library'],
        params: IdParamsSchema,
        response: {
          200: ActivityTemplateSchema,
          404: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const [updated] = await opts.db
        .update(activityTemplates)
        .set({ archivedAt: new Date() })
        .where(eq(activityTemplates.id, id))
        .returning();

      if (!updated) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Activity template ${id} not found`));
      }

      return reply.status(200).send(serializeActivityTemplate(updated));
    },
  );

  typedApp.post(
    '/api/v1/activity-templates/:id/restore',
    {
      schema: {
        summary: 'Restore a soft-archived activity template',
        tags: ['Activity Library'],
        params: IdParamsSchema,
        response: {
          200: ActivityTemplateSchema,
          404: ApiErrorEnvelopeSchema,
          409: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const [existing] = await opts.db
        .select()
        .from(activityTemplates)
        .where(eq(activityTemplates.id, id));

      if (!existing) {
        return reply
          .status(404)
          .send(buildErrorEnvelope('NOT_FOUND', `Activity template ${id} not found`));
      }

      try {
        const [updated] = await opts.db
          .update(activityTemplates)
          .set({ archivedAt: null })
          .where(eq(activityTemplates.id, id))
          .returning();

        return reply.status(200).send(serializeActivityTemplate(updated!));
      } catch (err) {
        if (isPgUniqueViolation(err, 'uq_activity_templates_active_name')) {
          return reply
            .status(409)
            .send(
              buildErrorEnvelope(
                'TEMPLATE_NAME_CONFLICT',
                `Cannot restore "${existing.name}" because an active ${existing.kind} template with that name already exists`,
              ),
            );
        }
        throw err;
      }
    },
  );
};
