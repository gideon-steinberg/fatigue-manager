import { z } from 'zod';
import { TimeOfDaySchema } from '../enums.js';
import { BooleanQueryParamSchema, IsoDateSchema, IsoDateTimeSchema, UuidSchema } from './common.js';

export const FatigueLevelSchema = z
  .number()
  .int('Fatigue level must be a whole number')
  .min(1, 'Fatigue level must be between 1 and 10')
  .max(10, 'Fatigue level must be between 1 and 10');

export const LINKED_ACTIVITY_ROLE_VALUES = ['start', 'end'] as const;
export const LinkedActivityRoleSchema = z.enum(LINKED_ACTIVITY_ROLE_VALUES);
export type LinkedActivityRole = z.infer<typeof LinkedActivityRoleSchema>;

export const LinkedActivityRefSchema = z.object({
  activityLogId: UuidSchema,
  activityName: z.string(),
  role: LinkedActivityRoleSchema,
});

export type LinkedActivityRef = z.infer<typeof LinkedActivityRefSchema>;

export const LinkedFatigueSummarySchema = z.object({
  id: UuidSchema,
  entryDate: IsoDateSchema,
  recordedAt: IsoDateTimeSchema,
  timeOfDay: TimeOfDaySchema,
  fatigueLevel: FatigueLevelSchema,
  isCrashFlare: z.boolean(),
  notes: z.string().nullable(),
});

export type LinkedFatigueSummary = z.infer<typeof LinkedFatigueSummarySchema>;

export const FatigueEntrySchema = z.object({
  id: UuidSchema,
  entryDate: IsoDateSchema,
  recordedAt: IsoDateTimeSchema,
  timeOfDay: TimeOfDaySchema,
  fatigueLevel: FatigueLevelSchema,
  isCrashFlare: z.boolean(),
  notes: z.string().nullable(),
  linkedActivities: z.array(LinkedActivityRefSchema),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type FatigueEntry = z.infer<typeof FatigueEntrySchema>;

export const FatigueEntriesResponseSchema = z.object({
  items: z.array(FatigueEntrySchema),
});

export type FatigueEntriesResponse = z.infer<typeof FatigueEntriesResponseSchema>;

export const ListFatigueEntriesQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  crashOnly: BooleanQueryParamSchema.optional(),
});

export type ListFatigueEntriesQuery = z.infer<typeof ListFatigueEntriesQuerySchema>;

export const CreateFatigueEntrySchema = z.object({
  fatigueLevel: FatigueLevelSchema,
  entryDate: IsoDateSchema.optional(),
  timeOfDay: TimeOfDaySchema.optional(),
  isCrashFlare: z.boolean().optional().default(false),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export type CreateFatigueEntryInput = z.infer<typeof CreateFatigueEntrySchema>;

export const UpdateFatigueEntrySchema = z.object({
  entryDate: IsoDateSchema.optional(),
  timeOfDay: TimeOfDaySchema.optional(),
  fatigueLevel: FatigueLevelSchema.optional(),
  isCrashFlare: z.boolean().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export type UpdateFatigueEntryInput = z.infer<typeof UpdateFatigueEntrySchema>;
