import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ApiErrorEnvelopeSchema, HealthResponseSchema } from '@fatigue/shared';
import type { Pool } from 'pg';
import { buildErrorEnvelope } from '../utils/errors.js';

export interface HealthRouteOptions {
  pool: Pool;
}

export const healthRoutes: FastifyPluginAsync<HealthRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/health',
    {
      schema: {
        summary: 'Liveness and PostgreSQL connectivity check',
        tags: ['System'],
        response: {
          200: HealthResponseSchema,
          503: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (_request, reply) => {
      try {
        await opts.pool.query('SELECT 1');
        return reply.status(200).send({
          status: 'ok',
          db: 'connected',
        });
      } catch (err) {
        app.log.error({ err }, 'Database healthcheck failed');
        return reply
          .status(503)
          .send(buildErrorEnvelope('DB_UNAVAILABLE', 'Database connection check failed'));
      }
    },
  );
};
