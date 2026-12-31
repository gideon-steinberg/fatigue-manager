import { z } from 'zod';
import { ActivityKindSchema, EventStatusSchema } from '../enums.js';
import { getNzDateString } from '../utils/dates.js';
import { ActivityCheckInInputSchema } from './activity.js';
import { IsoDateSchema, IsoDateTimeSchema, LocalTime24hSchema, UuidSchema } from './common.js';

const TrimmedTitleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(200, 'Title must be 200 characters or fewer');

const OptionalCategorySchema = z.string().trim().max(100).nullable().optional();
const OptionalNotesSchema = z.string().trim().max(2000).nullable().optional();

export const EditableEventStatusSchema = z.enum(['upcoming', 'completed_without_log', 'cancelled']);
export type EditableEventStatus = z.infer<typeof EditableEventStatusSchema>;

export const UpcomingEventSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  eventDate: IsoDateSchema,
  startTime: LocalTime24hSchema.nullable(),
  kind: ActivityKindSchema,
  activityTemplateId: UuidSchema.nullable(),
  status: EventStatusSchema,
  notes: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type UpcomingEvent = z.infer<typeof UpcomingEventSchema>;

export const UpcomingEventsResponseSchema = z.object({
  items: z.array(UpcomingEventSchema),
});

export type UpcomingEventsResponse = z.infer<typeof UpcomingEventsResponseSchema>;

export const ListUpcomingEventsQuerySchema = z.object({
  status: EventStatusSchema.optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
});

export type ListUpcomingEventsQuery = z.infer<typeof ListUpcomingEventsQuerySchema>;

export const CreateUpcomingEventSchema = z.object({
  title: TrimmedTitleSchema,
  eventDate: IsoDateSchema,
  startTime: LocalTime24hSchema.nullable().optional(),
  kind: ActivityKindSchema.optional(),
  activityTemplateId: UuidSchema.nullable().optional(),
  notes: OptionalNotesSchema,
});

export type CreateUpcomingEventInput = z.infer<typeof CreateUpcomingEventSchema>;

export const UpdateUpcomingEventSchema = z.object({
  title: TrimmedTitleSchema.optional(),
  eventDate: IsoDateSchema.optional(),
  startTime: LocalTime24hSchema.nullable().optional(),
  kind: ActivityKindSchema.optional(),
  activityTemplateId: UuidSchema.nullable().optional(),
  status: EditableEventStatusSchema.optional(),
  notes: OptionalNotesSchema,
});

export type UpdateUpcomingEventInput = z.infer<typeof UpdateUpcomingEventSchema>;

function hasSameExistingCheckInId(
  start: z.infer<typeof ActivityCheckInInputSchema> | null | undefined,
  end: z.infer<typeof ActivityCheckInInputSchema> | null | undefined,
): boolean {
  return (
    start?.mode === 'existing' &&
    end?.mode === 'existing' &&
    start.fatigueEntryId === end.fatigueEntryId
  );
}

export const ConvertUpcomingEventSchema = z
  .object({
    activityDate: IsoDateSchema.optional(),
    activityName: TrimmedTitleSchema.optional(),
    kind: ActivityKindSchema.optional(),
    category: OptionalCategorySchema,
    startFatigueCheckIn: ActivityCheckInInputSchema.nullable().optional(),
    endFatigueCheckIn: ActivityCheckInInputSchema,
    startedAt: IsoDateTimeSchema.nullable().optional(),
    endedAt: IsoDateTimeSchema.nullable().optional(),
    timesAreEstimated: z.boolean().optional(),
    notes: OptionalNotesSchema,
  })
  .superRefine((data, ctx) => {
    if (data.endedAt && data.startedAt === null) {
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

    if (data.timesAreEstimated === true && data.startedAt === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['timesAreEstimated'],
        message: 'timesAreEstimated can only be true when startedAt is provided',
      });
    }

    const startNzDate = data.startedAt ? getNzDateString(new Date(data.startedAt)) : null;
    const endNzDate = data.endedAt ? getNzDateString(new Date(data.endedAt)) : null;

    if (startNzDate && endNzDate && startNzDate !== endNzDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message:
          'Start and end times must be on the same New Zealand calendar day (activities crossing midnight are not supported)',
      });
    }

    if (data.activityDate && startNzDate && startNzDate !== data.activityDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['startedAt'],
        message: `startedAt must fall on activityDate (${data.activityDate}) in Pacific/Auckland time`,
      });
    }

    if (data.activityDate && endNzDate && endNzDate !== data.activityDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endedAt'],
        message: `endedAt must fall on activityDate (${data.activityDate}) in Pacific/Auckland time`,
      });
    }

    const targetDate =
      data.activityDate ?? (data.startedAt ? getNzDateString(new Date(data.startedAt)) : undefined);
    if (targetDate) {
      if (data.startFatigueCheckIn?.mode === 'new' && data.startFatigueCheckIn.occurredAt) {
        if (getNzDateString(new Date(data.startFatigueCheckIn.occurredAt)) !== targetDate) {
          ctx.addIssue({
            code: 'custom',
            path: ['startFatigueCheckIn', 'occurredAt'],
            message: `Check-in occurredAt must fall on activityDate (${targetDate}) in Pacific/Auckland time`,
          });
        }
      }
      if (data.endFatigueCheckIn.mode === 'new' && data.endFatigueCheckIn.occurredAt) {
        if (getNzDateString(new Date(data.endFatigueCheckIn.occurredAt)) !== targetDate) {
          ctx.addIssue({
            code: 'custom',
            path: ['endFatigueCheckIn', 'occurredAt'],
            message: `Check-in occurredAt must fall on activityDate (${targetDate}) in Pacific/Auckland time`,
          });
        }
      }
    }

    if (hasSameExistingCheckInId(data.startFatigueCheckIn, data.endFatigueCheckIn)) {
      ctx.addIssue({
        code: 'custom',
        path: ['endFatigueCheckIn'],
        message: 'Starting and ending fatigue check-ins cannot reference the same check-in',
      });
    }
  });

export type ConvertUpcomingEventInput = z.infer<typeof ConvertUpcomingEventSchema>;
