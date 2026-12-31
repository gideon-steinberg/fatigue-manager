import { z } from 'zod';
import { ActivityLogSchema } from './activity.js';
import { IsoDateSchema } from './common.js';
import { DailyContextEntrySchema } from './dailyContext.js';
import { UpcomingEventSchema } from './event.js';
import { FatigueEntrySchema } from './fatigue.js';

export const TimelineQuerySchema = z
  .object({
    from: IsoDateSchema.optional(),
    to: IsoDateSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.from && data.to && data.from > data.to) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'to must be on or after from',
      });
    }
  });

export type TimelineQuery = z.infer<typeof TimelineQuerySchema>;

export const TimelineDaySchema = z.object({
  date: IsoDateSchema,
  dailyContext: z.array(DailyContextEntrySchema),
  fatigueEntries: z.array(FatigueEntrySchema),
  activities: z.array(ActivityLogSchema),
  upcomingEvents: z.array(UpcomingEventSchema),
});

export type TimelineDay = z.infer<typeof TimelineDaySchema>;

export const TimelineResponseSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  days: z.array(TimelineDaySchema),
});

export type TimelineResponse = z.infer<typeof TimelineResponseSchema>;
