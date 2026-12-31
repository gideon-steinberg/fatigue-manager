import { z } from 'zod';
import { APP_LOCALE, APP_TIMEZONE } from '../utils/locale.js';
import { ActivityLogSchema, ActivityTemplateSchema } from './activity.js';
import { IsoDateSchema, IsoDateTimeSchema } from './common.js';
import { DailyContextEntrySchema, DailyFactorTemplateSchema } from './dailyContext.js';
import { UpcomingEventSchema } from './event.js';
import { FatigueEntrySchema } from './fatigue.js';
import { UserSettingsSchema } from './settings.js';

export const EXPORT_CSV_DATASET_VALUES = [
  'fatigue_entries',
  'activity_logs',
  'daily_context_entries',
  'upcoming_events',
] as const;

export const ExportCsvDatasetSchema = z.enum(EXPORT_CSV_DATASET_VALUES);
export type ExportCsvDataset = z.infer<typeof ExportCsvDatasetSchema>;

function validateOptionalDateRange(
  data: { from?: string; to?: string },
  ctx: z.RefinementCtx,
): void {
  if (data.from && data.to && data.from > data.to) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: 'to must be on or after from',
    });
  }
}

export const ExportDateRangeQuerySchema = z
  .object({
    from: IsoDateSchema.optional(),
    to: IsoDateSchema.optional(),
  })
  .superRefine(validateOptionalDateRange);

export type ExportDateRangeQuery = z.infer<typeof ExportDateRangeQuerySchema>;

export const ExportCsvQuerySchema = z
  .object({
    dataset: ExportCsvDatasetSchema,
    from: IsoDateSchema.optional(),
    to: IsoDateSchema.optional(),
  })
  .superRefine(validateOptionalDateRange);

export type ExportCsvQuery = z.infer<typeof ExportCsvQuerySchema>;

export const ExportJsonSnapshotSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: IsoDateTimeSchema,
  timezone: z.literal(APP_TIMEZONE),
  locale: z.literal(APP_LOCALE),
  dateRange: z.object({
    from: IsoDateSchema.nullable(),
    to: IsoDateSchema.nullable(),
  }),
  settings: UserSettingsSchema,
  activityTemplates: z.array(ActivityTemplateSchema),
  dailyFactorTemplates: z.array(DailyFactorTemplateSchema),
  fatigueEntries: z.array(FatigueEntrySchema),
  activityLogs: z.array(ActivityLogSchema),
  dailyContextEntries: z.array(DailyContextEntrySchema),
  upcomingEvents: z.array(UpcomingEventSchema),
});

export type ExportJsonSnapshot = z.infer<typeof ExportJsonSnapshotSchema>;
