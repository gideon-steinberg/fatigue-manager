import { z } from 'zod';
import { ThemeSchema } from '../enums.js';
import { IsoDateTimeSchema } from './common.js';

export const UserSettingsSchema = z.object({
  theme: ThemeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const UpdateSettingsSchema = z.object({
  theme: ThemeSchema.optional(),
});

export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;
