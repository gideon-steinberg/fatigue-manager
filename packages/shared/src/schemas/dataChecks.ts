import { z } from 'zod';
import { ActivityLogSchema } from './activity.js';
import { IsoDateSchema } from './common.js';
import { FatigueEntrySchema } from './fatigue.js';

export const CHRONOLOGY_ISSUE_CODE_VALUES = [
  'start_checkin_after_end_checkin',
  'checkin_date_mismatch',
  'checkin_time_conflicts_with_activity',
  'overlapping_activities',
  'activity_timestamp_date_mismatch',
  'activity_time_of_day_mismatch',
  'fatigue_timestamp_date_mismatch',
  'fatigue_time_of_day_mismatch',
] as const;

export const ChronologyIssueCodeSchema = z.enum(CHRONOLOGY_ISSUE_CODE_VALUES);
export type ChronologyIssueCode = z.infer<typeof ChronologyIssueCodeSchema>;

export const CHRONOLOGY_ISSUE_SEVERITY_VALUES = ['error', 'warning'] as const;
export const ChronologyIssueSeveritySchema = z.enum(CHRONOLOGY_ISSUE_SEVERITY_VALUES);
export type ChronologyIssueSeverity = z.infer<typeof ChronologyIssueSeveritySchema>;

export const ChronologyCheckQuerySchema = z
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

export type ChronologyCheckQuery = z.infer<typeof ChronologyCheckQuerySchema>;

export const ChronologyIssueSchema = z.object({
  id: z.string().min(1),
  code: ChronologyIssueCodeSchema,
  severity: ChronologyIssueSeveritySchema,
  date: IsoDateSchema,
  title: z.string().min(1),
  message: z.string().min(1),
  timesAreEstimated: z.boolean(),
  activities: z.array(ActivityLogSchema),
  fatigueEntries: z.array(FatigueEntrySchema),
});

export type ChronologyIssue = z.infer<typeof ChronologyIssueSchema>;

export const ChronologyCheckSummarySchema = z.object({
  totalIssues: z.number().int().min(0),
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  checkedActivitiesCount: z.number().int().min(0),
  checkedFatigueEntriesCount: z.number().int().min(0),
});

export type ChronologyCheckSummary = z.infer<typeof ChronologyCheckSummarySchema>;

export const ChronologyCheckResponseSchema = z.object({
  checkedFrom: IsoDateSchema.nullable(),
  checkedTo: IsoDateSchema.nullable(),
  summary: ChronologyCheckSummarySchema,
  items: z.array(ChronologyIssueSchema),
});

export type ChronologyCheckResponse = z.infer<typeof ChronologyCheckResponseSchema>;
