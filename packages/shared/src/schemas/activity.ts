import { z } from 'zod';
import { ActivityKindSchema, ActivityLogStatusSchema, TimeOfDaySchema } from '../enums.js';
import { getNzDateString } from '../utils/dates.js';
import { BooleanQueryParamSchema, IsoDateSchema, IsoDateTimeSchema, UuidSchema } from './common.js';
import { FatigueLevelSchema, LinkedFatigueSummarySchema } from './fatigue.js';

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

// --- Linked Fatigue Check-In Input (ADR-006) ---

export const NewActivityCheckInInputSchema = z.object({
  mode: z.literal('new'),
  fatigueLevel: FatigueLevelSchema,
  isCrashFlare: z.boolean().optional(),
  occurredAt: IsoDateTimeSchema.nullable().optional(),
  timeOfDay: TimeOfDaySchema.optional(),
  notes: OptionalNotesSchema,
});

export type NewActivityCheckInInput = z.infer<typeof NewActivityCheckInInputSchema>;

export const ExistingActivityCheckInInputSchema = z.object({
  mode: z.literal('existing'),
  fatigueEntryId: UuidSchema,
});

export type ExistingActivityCheckInInput = z.infer<typeof ExistingActivityCheckInInputSchema>;

export const ActivityCheckInInputSchema = z.discriminatedUnion('mode', [
  NewActivityCheckInInputSchema,
  ExistingActivityCheckInInputSchema,
]);

export type ActivityCheckInInput = z.infer<typeof ActivityCheckInInputSchema>;

function hasSameExistingCheckInId(
  start: ActivityCheckInInput | null | undefined,
  end: ActivityCheckInInput | null | undefined,
): boolean {
  return (
    start?.mode === 'existing' &&
    end?.mode === 'existing' &&
    start.fatigueEntryId === end.fatigueEntryId
  );
}

function validateSingleDayTimes(
  ctx: z.RefinementCtx,
  activityDate: string | undefined,
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
): void {
  const startNzDate = startedAt ? getNzDateString(new Date(startedAt)) : null;
  const endNzDate = endedAt ? getNzDateString(new Date(endedAt)) : null;

  if (startNzDate && endNzDate && startNzDate !== endNzDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['endedAt'],
      message:
        'Start and end times must be on the same New Zealand calendar day (activities crossing midnight are not supported)',
    });
  }

  if (activityDate && startNzDate && startNzDate !== activityDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['startedAt'],
      message: `startedAt must fall on activityDate (${activityDate}) in Pacific/Auckland time`,
    });
  }

  if (activityDate && endNzDate && endNzDate !== activityDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['endedAt'],
      message: `endedAt must fall on activityDate (${activityDate}) in Pacific/Auckland time`,
    });
  }
}

function validateCheckInOccurredAt(
  ctx: z.RefinementCtx,
  fieldPath: 'startFatigueCheckIn' | 'endFatigueCheckIn',
  checkIn: ActivityCheckInInput | null | undefined,
  targetDate: string | undefined,
): void {
  if (targetDate && checkIn?.mode === 'new' && checkIn.occurredAt) {
    const occurredDateNz = getNzDateString(new Date(checkIn.occurredAt));
    if (occurredDateNz !== targetDate) {
      ctx.addIssue({
        code: 'custom',
        path: [fieldPath, 'occurredAt'],
        message: `Check-in occurredAt must fall on activityDate (${targetDate}) in Pacific/Auckland time`,
      });
    }
  }
}

// --- Activity Templates ---

export const ActivityTemplateSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  kind: ActivityKindSchema,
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
  category: OptionalCategorySchema,
  defaultDurationMinutes: DurationMinutesSchema.nullable().optional(),
  notes: OptionalNotesSchema,
});

export type CreateActivityTemplateInput = z.infer<typeof CreateActivityTemplateSchema>;

export const UpdateActivityTemplateSchema = z.object({
  name: TrimmedNameSchema.optional(),
  kind: ActivityKindSchema.optional(),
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
  timesAreEstimated: z.boolean(),
  timeOfDay: TimeOfDaySchema.nullable(),
  activityTemplateId: UuidSchema.nullable(),
  activityName: z.string(),
  kind: ActivityKindSchema,
  category: z.string().nullable(),
  startFatigueEntryId: UuidSchema.nullable(),
  endFatigueEntryId: UuidSchema.nullable(),
  startFatigueEntry: LinkedFatigueSummarySchema.nullable(),
  endFatigueEntry: LinkedFatigueSummarySchema.nullable(),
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

export const ActivityLogMutationResponseSchema = z.object({
  activity: ActivityLogSchema,
  createdFatigueEntryIds: z.array(UuidSchema),
});

export type ActivityLogMutationResponse = z.infer<typeof ActivityLogMutationResponseSchema>;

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
    startFatigueCheckIn: ActivityCheckInInputSchema.nullable().optional(),
    endFatigueCheckIn: ActivityCheckInInputSchema,
    activityDate: IsoDateSchema.optional(),
    startedAt: IsoDateTimeSchema.nullable().optional(),
    endedAt: IsoDateTimeSchema.nullable().optional(),
    timesAreEstimated: z.boolean().optional(),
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

    if (data.timesAreEstimated === true && !data.startedAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['timesAreEstimated'],
        message: 'timesAreEstimated can only be true when startedAt is provided',
      });
    }

    validateSingleDayTimes(ctx, data.activityDate, data.startedAt, data.endedAt);

    const targetDate =
      data.activityDate ?? (data.startedAt ? getNzDateString(new Date(data.startedAt)) : undefined);
    validateCheckInOccurredAt(ctx, 'startFatigueCheckIn', data.startFatigueCheckIn, targetDate);
    validateCheckInOccurredAt(ctx, 'endFatigueCheckIn', data.endFatigueCheckIn, targetDate);

    if (hasSameExistingCheckInId(data.startFatigueCheckIn, data.endFatigueCheckIn)) {
      ctx.addIssue({
        code: 'custom',
        path: ['endFatigueCheckIn'],
        message: 'Starting and ending fatigue check-ins cannot reference the same check-in',
      });
    }
  });

export type CreateActivityLogInput = z.infer<typeof CreateActivityLogSchema>;

export const StartActivityLogSchema = z
  .object({
    activityTemplateId: UuidSchema.nullable().optional(),
    activityName: TrimmedNameSchema.optional(),
    kind: ActivityKindSchema.optional(),
    category: OptionalCategorySchema,
    startFatigueCheckIn: ActivityCheckInInputSchema.nullable().optional(),
    startedAt: IsoDateTimeSchema.optional(),
    timesAreEstimated: z.boolean().optional(),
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

    const startTargetDate = data.startedAt ? getNzDateString(new Date(data.startedAt)) : undefined;
    validateCheckInOccurredAt(
      ctx,
      'startFatigueCheckIn',
      data.startFatigueCheckIn,
      startTargetDate,
    );
  });

export type StartActivityLogInput = z.infer<typeof StartActivityLogSchema>;

export const FinishActivityLogSchema = z
  .object({
    startFatigueCheckIn: ActivityCheckInInputSchema.nullable().optional(),
    endFatigueCheckIn: ActivityCheckInInputSchema,
    startedAt: IsoDateTimeSchema.optional(),
    endedAt: IsoDateTimeSchema.optional(),
    timesAreEstimated: z.boolean().optional(),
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

    validateSingleDayTimes(ctx, data.activityDate, data.startedAt, data.endedAt);

    const targetDate =
      data.activityDate ?? (data.startedAt ? getNzDateString(new Date(data.startedAt)) : undefined);
    validateCheckInOccurredAt(ctx, 'startFatigueCheckIn', data.startFatigueCheckIn, targetDate);
    validateCheckInOccurredAt(ctx, 'endFatigueCheckIn', data.endFatigueCheckIn, targetDate);

    if (hasSameExistingCheckInId(data.startFatigueCheckIn, data.endFatigueCheckIn)) {
      ctx.addIssue({
        code: 'custom',
        path: ['endFatigueCheckIn'],
        message: 'Starting and ending fatigue check-ins cannot reference the same check-in',
      });
    }
  });

export type FinishActivityLogInput = z.infer<typeof FinishActivityLogSchema>;

export const UpdateActivityLogSchema = z
  .object({
    activityDate: IsoDateSchema.optional(),
    activityName: TrimmedNameSchema.optional(),
    kind: ActivityKindSchema.optional(),
    category: OptionalCategorySchema,
    startFatigueCheckIn: ActivityCheckInInputSchema.nullable().optional(),
    endFatigueCheckIn: ActivityCheckInInputSchema.optional(),
    startedAt: IsoDateTimeSchema.nullable().optional(),
    endedAt: IsoDateTimeSchema.nullable().optional(),
    timesAreEstimated: z.boolean().optional(),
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

    if (data.timesAreEstimated === true && data.startedAt === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['timesAreEstimated'],
        message: 'timesAreEstimated can only be true when startedAt is provided',
      });
    }

    validateSingleDayTimes(ctx, data.activityDate, data.startedAt, data.endedAt);

    const targetDate =
      data.activityDate ?? (data.startedAt ? getNzDateString(new Date(data.startedAt)) : undefined);
    validateCheckInOccurredAt(ctx, 'startFatigueCheckIn', data.startFatigueCheckIn, targetDate);
    validateCheckInOccurredAt(ctx, 'endFatigueCheckIn', data.endFatigueCheckIn, targetDate);

    if (hasSameExistingCheckInId(data.startFatigueCheckIn, data.endFatigueCheckIn)) {
      ctx.addIssue({
        code: 'custom',
        path: ['endFatigueCheckIn'],
        message: 'Starting and ending fatigue check-ins cannot reference the same check-in',
      });
    }
  });

export type UpdateActivityLogInput = z.infer<typeof UpdateActivityLogSchema>;
