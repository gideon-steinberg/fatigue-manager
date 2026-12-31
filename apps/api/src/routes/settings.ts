import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { eq } from 'drizzle-orm';
import { ApiErrorEnvelopeSchema, UpdateSettingsSchema, UserSettingsSchema } from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { userSettings, type UserSettingsRow } from '../db/schema.js';
import { serializeUserSettings } from '../db/serializers.js';

export interface SettingsRouteOptions {
  db: DbClient['db'];
}

export async function ensureUserSettingsRow(db: DbClient['db']): Promise<UserSettingsRow> {
  const [existing] = await db.select().from(userSettings).where(eq(userSettings.id, 1));
  if (existing) {
    return existing;
  }

  await db.insert(userSettings).values({ id: 1, theme: 'light' }).onConflictDoNothing();
  const [ensured] = await db.select().from(userSettings).where(eq(userSettings.id, 1));
  return ensured!;
}

export const settingsRoutes: FastifyPluginAsync<SettingsRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/settings',
    {
      schema: {
        summary: 'Fetch singleton personal user settings',
        tags: ['Settings'],
        response: {
          200: UserSettingsSchema,
        },
      },
    },
    async () => {
      const row = await ensureUserSettingsRow(opts.db);
      return serializeUserSettings(row);
    },
  );

  typedApp.patch(
    '/api/v1/settings',
    {
      schema: {
        summary: 'Update singleton personal user settings',
        tags: ['Settings'],
        body: UpdateSettingsSchema,
        response: {
          200: UserSettingsSchema,
          400: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request) => {
      const existing = await ensureUserSettingsRow(opts.db);
      if (request.body.theme === undefined) {
        return serializeUserSettings(existing);
      }

      const [updated] = await opts.db
        .update(userSettings)
        .set({ theme: request.body.theme })
        .where(eq(userSettings.id, 1))
        .returning();

      return serializeUserSettings(updated!);
    },
  );
};
