import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://fatigue_app:local_dev_password_change_if_desired@127.0.0.1:5433/fatigue_manager_test',
  },
});
