import { buildApp } from './app.js';
import { createDbClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';

const PORT = Number(process.env.PORT ?? 3001);
const HOST = '0.0.0.0';
const LOG_LEVEL = process.env.LOG_LEVEL ?? 'info';

async function main(): Promise<void> {
  const dbClient = createDbClient();
  const app = await buildApp({
    dbClient,
    logger: { level: LOG_LEVEL },
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Shutting down API server');
    try {
      await app.close();
      await dbClient.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    app.log.info('Running startup database migrations and SQL views');
    await runMigrations(dbClient.pool);
    await app.listen({ port: PORT, host: HOST });
    app.log.info({ port: PORT, host: HOST }, 'Fatigue Manager API listening');
  } catch (err) {
    app.log.error({ err }, 'Failed to start API server');
    await dbClient.close();
    process.exit(1);
  }
}

void main();
