import { z } from 'zod';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export const IsoDateSchema = z
  .string()
  .regex(ISO_DATE_RE, 'Expected YYYY-MM-DD calendar date')
  .refine(isValidCalendarDate, 'Date must be a valid calendar date');

const LOCAL_TIME_24H_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const LocalTime24hSchema = z
  .string()
  .regex(LOCAL_TIME_24H_RE, 'Expected 24-hour local time (HH:mm)');

export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

export const UuidSchema = z.uuid();

export const BooleanQueryParamSchema = z.enum(['true', 'false']);

export const ApiErrorDetailSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(ApiErrorDetailSchema).optional(),
  }),
});

export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  db: z.literal('connected'),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
