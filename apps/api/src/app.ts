import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { DbClient } from './db/client.js';
import { activityLogRoutes } from './routes/activityLogs.js';
import { activityTemplateRoutes } from './routes/activityTemplates.js';
import { dailyContextRoutes } from './routes/dailyContext.js';
import { dailyFactorTemplateRoutes } from './routes/dailyFactorTemplates.js';
import { dataCheckRoutes } from './routes/dataChecks.js';
import { eventRoutes } from './routes/events.js';
import { exportRoutes } from './routes/export.js';
import { fatigueRoutes } from './routes/fatigue.js';
import { healthRoutes } from './routes/health.js';
import { settingsRoutes } from './routes/settings.js';
import { timelineRoutes } from './routes/timeline.js';
import { buildErrorEnvelope } from './utils/errors.js';

export interface BuildAppOptions {
  dbClient: DbClient;
  logger?: boolean | { level: string };
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Fatigue Manager API',
        version: '0.1.0',
        description:
          'Local-only personal API for logging fatigue check-ins, activities, daily context, and upcoming events.',
      },
      servers: [{ url: 'http://127.0.0.1:8080' }],
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: '/api/docs',
  });

  app.get(
    '/api/v1/openapi.json',
    {
      schema: { hide: true },
    },
    async () => app.swagger(),
  );

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(buildErrorEnvelope('NOT_FOUND', `Route ${request.method} ${request.url} not found`));
  });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((issue) => ({
        path: issue.instancePath.replace(/^\//, '') || issue.keyword,
        message: issue.message ?? 'Invalid value',
      }));
      return reply
        .status(400)
        .send(buildErrorEnvelope('VALIDATION_ERROR', 'Request validation failed', details));
    }

    const statusCode =
      typeof error.statusCode === 'number' && error.statusCode >= 400 ? error.statusCode : 500;
    const code = statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : (error.code ?? 'REQUEST_ERROR');
    const message =
      statusCode >= 500 ? 'An unexpected server error occurred' : error.message || 'Request failed';

    if (statusCode >= 500) {
      app.log.error({ err: error }, 'Unhandled server error');
    }

    return reply.status(statusCode).send(buildErrorEnvelope(code, message));
  });

  await app.register(healthRoutes, { pool: options.dbClient.pool });
  await app.register(settingsRoutes, { db: options.dbClient.db });
  await app.register(fatigueRoutes, { db: options.dbClient.db });
  await app.register(activityTemplateRoutes, { db: options.dbClient.db });
  await app.register(activityLogRoutes, { db: options.dbClient.db });
  await app.register(dailyFactorTemplateRoutes, { db: options.dbClient.db });
  await app.register(dailyContextRoutes, { db: options.dbClient.db });
  await app.register(dataCheckRoutes, { db: options.dbClient.db });
  await app.register(eventRoutes, { db: options.dbClient.db });
  await app.register(timelineRoutes, { db: options.dbClient.db });
  await app.register(exportRoutes, { db: options.dbClient.db });

  return app;
}
