import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ApiErrorEnvelopeSchema,
  ChronologyCheckQuerySchema,
  ChronologyCheckResponseSchema,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { runChronologyCheck } from '../services/chronologyCheck.js';

export interface DataCheckRouteOptions {
  db: DbClient['db'];
}

export const dataCheckRoutes: FastifyPluginAsync<DataCheckRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/data-checks/chronology',
    {
      schema: {
        summary: 'Scan completed activities and fatigue check-ins for chronological anomalies',
        tags: ['Data Checks'],
        querystring: ChronologyCheckQuerySchema,
        response: {
          200: ChronologyCheckResponseSchema,
          400: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request) => {
      return runChronologyCheck(opts.db, request.query);
    },
  );
};
