import { z } from 'zod';
import { BooleanQueryParamSchema, IsoDateSchema, IsoDateTimeSchema, UuidSchema } from './common.js';

const TrimmedLabelSchema = z
  .string()
  .trim()
  .min(1, 'Label is required')
  .max(200, 'Label must be 200 characters or fewer');

const OptionalCategorySchema = z.string().trim().max(100).nullable().optional();
const OptionalNotesSchema = z.string().trim().max(2000).nullable().optional();

// --- Daily Factor Templates ---

export const DailyFactorTemplateSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  category: z.string().nullable(),
  notes: z.string().nullable(),
  archivedAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type DailyFactorTemplate = z.infer<typeof DailyFactorTemplateSchema>;

export const DailyFactorTemplatesResponseSchema = z.object({
  items: z.array(DailyFactorTemplateSchema),
});

export type DailyFactorTemplatesResponse = z.infer<typeof DailyFactorTemplatesResponseSchema>;

export const ListDailyFactorTemplatesQuerySchema = z.object({
  includeArchived: BooleanQueryParamSchema.optional(),
});

export type ListDailyFactorTemplatesQuery = z.infer<typeof ListDailyFactorTemplatesQuerySchema>;

export const CreateDailyFactorTemplateSchema = z.object({
  name: TrimmedLabelSchema,
  category: OptionalCategorySchema,
  notes: OptionalNotesSchema,
});

export type CreateDailyFactorTemplateInput = z.infer<typeof CreateDailyFactorTemplateSchema>;

export const UpdateDailyFactorTemplateSchema = z.object({
  name: TrimmedLabelSchema.optional(),
  category: OptionalCategorySchema,
  notes: OptionalNotesSchema,
});

export type UpdateDailyFactorTemplateInput = z.infer<typeof UpdateDailyFactorTemplateSchema>;

// --- Daily Context Entries ---

export const DailyContextEntrySchema = z.object({
  id: UuidSchema,
  entryDate: IsoDateSchema,
  factorTemplateId: UuidSchema.nullable(),
  label: z.string(),
  notes: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export type DailyContextEntry = z.infer<typeof DailyContextEntrySchema>;

export const DailyContextEntriesResponseSchema = z.object({
  items: z.array(DailyContextEntrySchema),
});

export type DailyContextEntriesResponse = z.infer<typeof DailyContextEntriesResponseSchema>;

export const ListDailyContextQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  factorTemplateId: UuidSchema.optional(),
});

export type ListDailyContextQuery = z.infer<typeof ListDailyContextQuerySchema>;

export const CreateDailyContextEntrySchema = z
  .object({
    entryDate: IsoDateSchema.optional(),
    factorTemplateId: UuidSchema.nullable().optional(),
    label: TrimmedLabelSchema.optional(),
    notes: OptionalNotesSchema,
  })
  .superRefine((data, ctx) => {
    if (!data.factorTemplateId && !data.label) {
      ctx.addIssue({
        code: 'custom',
        path: ['label'],
        message: 'label is required when factorTemplateId is not provided',
      });
    }
  });

export type CreateDailyContextEntryInput = z.infer<typeof CreateDailyContextEntrySchema>;

export const UpdateDailyContextEntrySchema = z.object({
  entryDate: IsoDateSchema.optional(),
  label: TrimmedLabelSchema.optional(),
  notes: OptionalNotesSchema,
});

export type UpdateDailyContextEntryInput = z.infer<typeof UpdateDailyContextEntrySchema>;

export const CopyDailyContextInputSchema = z.object({
  sourceDate: IsoDateSchema.optional(),
  targetDate: IsoDateSchema.optional(),
});

export type CopyDailyContextInput = z.infer<typeof CopyDailyContextInputSchema>;

export const CopyDailyContextResponseSchema = z.object({
  copied: z.array(DailyContextEntrySchema),
  skippedCount: z.number().int().min(0),
});

export type CopyDailyContextResponse = z.infer<typeof CopyDailyContextResponseSchema>;
