import { z } from 'zod';
import { ActivityKindSchema, ActivityLogStatusSchema, TimeOfDaySchema } from '../enums.js';
import { BooleanQueryParamSchema, IsoDateSchema, IsoDateTimeSchema, UuidSchema } from './common.js';

export const ImpactLevelSchema = z
  .number()
  .int('Impact level must be a whole number')
  .min(1, 'Impact level must be between 1 and 5')
  .max(5, 'Impact level must be between 1 and 5');

export const DurationMinutesSchema = z
  .number()
  .int('Duration must be a whole number of minutes')
  .min(1, 'Duration must be at least 1 minute')
  .max(10080, 'Duration cannot exceed 7 days');

const TrimmedNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(200, 'Name must be 200 characters or fewer');

const OptionalCategorySchema = z.string().trim().max(100).nullable().optional();
const OptionalNotesSchema = z.string().trim().max(2000).nullable().optional();

// --- Activity Templates ---

export const ActivityTemplateSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  kind: ActivityKindSchema,
  defaultImpact: ImpactLevelSchema.nullable(),
  category: z.string().nullable(),
  defaultDurationMinutes: DurationMinutesSchema.nullable(),
  notes: z.string().nullable(),
  archivedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type ActivityTemplate = z.infer<typeof ActivityTemplateSchema>;

export const ActivityTemplatesResponseSchema = z.object({
  items: z.array(ActivityTemplateSchema),
});

export type ActivityTemplatesResponse = z.infer<typeof ActivityTemplatesResponseSchema>;

export const ListActivityTemplatesQuerySchema = z.object({
  kind: ActivityKindSchema.optional(),
  includeArchived: BooleanQueryParamSchema.optional(),
});

export type ListActivityTemplatesQuery = z.infer<typeof ListActivityTemplatesQuerySchema>;

export const CreateActivityTemplateSchema = z.object({
  name: TrimmedNameSchema,
  kind: ActivityKindSchema,
  defaultImpact: ImpactLevelSchema.nullable().optional(),
  category: OptionalCategorySchema,
  defaultDurationMinutes: DurationMinutesSchema.nullable().optional(),
  notes: OptionalNotesSchema,
});

export type CreateActivityTemplateInput = z.infer<typeof CreateActivityTemplateSchema>;

export const UpdateActivityTemplateSchema = z.object({
  name: TrimmedNameSchema.optional(),
  kind: ActivityKindSchema.optional(),
  defaultImpact: ImpactLevelSchema.nullable().optional(),
  category: OptionalCategorySchema,
  defaultDurationMinutes: DurationMinutesSchema.nullable().optional(),
  notes: OptionalNotesSchema,
});

export type UpdateActivityTemplateInput = z.infer<typeof UpdateActivityTemplateSchema>;

// --- Activity Logs ---

export const ActivityLogSchema = z.object({
  id: UuidSchema,
  status: ActivityLogStatusSchema,
  activityDate: IsoDateSchema,
  startedAt: IsoDateTimeSchema.nullable(),
  endedAt: IsoDateTimeSchema.nullable(),
  timeOfDay: TimeOfDaySchema.nullable(),
  activityTemplateId: UuidSchema.nullable(),
  activityName: z.string(),
  kind: ActivityKindSchema,
  category: z.string().nullable(),
  impactLevel: ImpactLevelSchema.nullable(),
  durationMinutes: DurationMinutesSchema.nullable(),
  notes: z.string().nullable(),
  sourceEventId: UuidSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type ActivityLog = z.infer<typeof ActivityLogSchema>;

export const ActivityLogsResponseSchema = z.object({
  items: z.array(ActivityLogSchema),
});

export type ActivityLogsResponse = z.infer<typeof ActivityLogsResponseSchema>;

export const InProgressActivityResponseSchema = z.object({
  activity: ActivityLogSchema.nullable(),
});

export type InProgressActivityResponse = z.infer<typeof InProgressActivityResponseSchema>;

export const ListActivityLogsQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  kind: ActivityKindSchema.optional(),
  category: z.string().trim().min(1).optional(),
  templateId: UuidSchema.optional(),
  status: z.enum(['completed', 'in_progress', 'all']).optional(),
});

export type ListActivityLogsQuery = z.infer<typeof ListActivityLogsQuerySchema>;

export const CreateActivityLogSchema = z
  .object({
    activityTemplateId: UuidSchema.nullable().optional(),
    activityName: TrimmedNameSchema.optional(),
    kind: ActivityKindSchema.optional(),
    category: OptionalCategorySchema,
    impactLevel: ImpactLevelSchema.optional(),
    activityDate: IsoDateSchema.optional(),
    startedAt: IsoDateTimeSchema.nullable().optional(),
    endedAt: IsoDateTimeSchema.nullable().optional(),
    durationMinutes: DurationMinutesSchema.nullable().optional(),
    timeOfDay: TimeOfDaySchema.nullable().optional(),
    notes: OptionalNotesSchema,
  })
  .superRefine((data, ctx) => {
    if (!data.activityTemplateId) {
      if (!data.activityName) {
        ctx.addIssue({
          code: 'custom',
          path: ['activityName'],
          message: 'activityName is required when activityTemplateId is not provided',
        });
      }
      if (!data.kind) {
        ctx.addIssue({
          code: 'custom',
          path: ['kind'],
          message: 'kind is required when activityTemplateId is not provided',
        });
      }
      if (data.impactLevel === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['impactLevel'],
          message: 'impactLevel is required for ad-hoc completed activities',
        });
      }
    }

    if (data.endedAt && !data.startedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message: 'endedAt requires startedAt to also be provided',
      });
    }

    if (data.startedAt && data.endedAt) {
      if (new Date(data.endedAt).getTime() < new Date(data.startedAt).getTime()) {
        ctx.addIssue({
          code: 'custom',
          path: ['endedAt'],
          message: 'endedAt must be greater than or equal to startedAt',
        });
      }
    }
  });

export type CreateActivityLogInput = z.infer<typeof CreateActivityLogSchema>;

export const StartActivityLogSchema = z
  .object({
    activityTemplateId: UuidSchema.nullable().optional(),
    activityName: TrimmedNameSchema.optional(),
    kind: ActivityKindSchema.optional(),
    category: OptionalCategorySchema,
    startedAt: IsoDateTimeSchema.optional(),
    notes: OptionalNotesSchema,
  })
  .superRefine((data, ctx) => {
    if (!data.activityTemplateId) {
      if (!data.activityName) {
        ctx.addIssue({
          code: 'custom',
          path: ['activityName'],
          message: 'activityName is required when activityTemplateId is not provided',
        });
      }
      if (!data.kind) {
        ctx.addIssue({
          code: 'custom',
          path: ['kind'],
          message: 'kind is required when activityTemplateId is not provided',
        });
      }
    }
  });

export type StartActivityLogInput = z.infer<typeof StartActivityLogSchema>;

export const FinishActivityLogSchema = z
  .object({
    impactLevel: ImpactLevelSchema,
    startedAt: IsoDateTimeSchema.optional(),
    endedAt: IsoDateTimeSchema.optional(),
    durationMinutes: DurationMinutesSchema.nullable().optional(),
    activityDate: IsoDateSchema.optional(),
    timeOfDay: TimeOfDaySchema.nullable().optional(),
    category: OptionalCategorySchema,
    notes: OptionalNotesSchema,
  })
  .superRefine((data, ctx) => {
    if (data.startedAt && data.endedAt) {
      if (new Date(data.endedAt).getTime() < new Date(data.startedAt).getTime()) {
        ctx.addIssue({
          code: 'custom',
          path: ['endedAt'],
          message: 'endedAt must be greater than or equal to startedAt',
        });
      }
    }
  });

export type FinishActivityLogInput = z.infer<typeof FinishActivityLogSchema>;

export const UpdateActivityLogSchema = z
  .object({
    activityDate: IsoDateSchema.optional(),
    activityName: TrimmedNameSchema.optional(),
    kind: ActivityKindSchema.optional(),
    category: OptionalCategorySchema,
    impactLevel: ImpactLevelSchema.optional(),
    startedAt: IsoDateTimeSchema.nullable().optional(),
    endedAt: IsoDateTimeSchema.nullable().optional(),
    durationMinutes: DurationMinutesSchema.nullable().optional(),
    timeOfDay: TimeOfDaySchema.nullable().optional(),
    notes: OptionalNotesSchema,
  })
  .superRefine((data, ctx) => {
    if (data.startedAt && data.endedAt) {
      if (new Date(data.endedAt).getTime() < new Date(data.startedAt).getTime()) {
        ctx.addIssue({
          code: 'custom',
          path: ['endedAt'],
          message: 'endedAt must be greater than or equal to startedAt',
        });
      }
    }
  });

export type UpdateActivityLogInput = z.infer<typeof UpdateActivityLogSchema>;
