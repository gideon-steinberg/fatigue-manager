import { describe, expect, it } from 'vitest';
import {
  ApiErrorEnvelopeSchema,
  CreateFatigueEntrySchema,
  HealthResponseSchema,
  IsoDateSchema,
  UpdateSettingsSchema,
  UserSettingsSchema,
} from '../../index.js';

describe('Shared Zod schemas', () => {
  it('validates IsoDateSchema strictly', () => {
    expect(IsoDateSchema.safeParse('2026-12-30').success).toBe(true);
    expect(IsoDateSchema.safeParse('2026-02-29').success).toBe(false); // 2026 is not leap year
    expect(IsoDateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(IsoDateSchema.safeParse('30/12/2026').success).toBe(false);
  });

  it('enforces fatigueLevel 1-10 integer bounds', () => {
    expect(CreateFatigueEntrySchema.safeParse({ fatigueLevel: 1 }).success).toBe(true);
    expect(CreateFatigueEntrySchema.safeParse({ fatigueLevel: 10 }).success).toBe(true);
    expect(CreateFatigueEntrySchema.safeParse({ fatigueLevel: 0 }).success).toBe(false);
    expect(CreateFatigueEntrySchema.safeParse({ fatigueLevel: 11 }).success).toBe(false);
    expect(CreateFatigueEntrySchema.safeParse({ fatigueLevel: 5.5 }).success).toBe(false);

    const parsed = CreateFatigueEntrySchema.parse({ fatigueLevel: 7 });
    expect(parsed.isCrashFlare).toBe(false);
  });

  it('validates settings, health, and error envelope schemas', () => {
    expect(
      UserSettingsSchema.safeParse({
        theme: 'light',
        updatedAt: '2026-12-30T10:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(UpdateSettingsSchema.safeParse({ theme: 'dark' }).success).toBe(true);
    expect(UpdateSettingsSchema.safeParse({ theme: 'sepia' }).success).toBe(false);

    expect(HealthResponseSchema.safeParse({ status: 'ok', db: 'connected' }).success).toBe(true);
    expect(
      ApiErrorEnvelopeSchema.safeParse({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid payload',
          details: [{ path: 'fatigueLevel', message: 'Too big' }],
        },
      }).success,
    ).toBe(true);
  });
});
