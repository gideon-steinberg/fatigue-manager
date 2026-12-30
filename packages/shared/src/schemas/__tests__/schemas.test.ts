import { describe, expect, it } from 'vitest';
import {
  ApiErrorEnvelopeSchema,
  CreateActivityLogSchema,
  CreateActivityTemplateSchema,
  CreateDailyContextEntrySchema,
  CreateDailyFactorTemplateSchema,
  CreateFatigueEntrySchema,
  FinishActivityLogSchema,
  HealthResponseSchema,
  IsoDateSchema,
  StartActivityLogSchema,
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

  it('validates activity template and log schemas including time-order rules', () => {
    expect(
      CreateActivityTemplateSchema.safeParse({
        name: '  Grocery shopping  ',
        kind: 'draining',
        defaultImpact: null,
        category: 'Errands',
      }).success,
    ).toBe(true);
    expect(CreateActivityTemplateSchema.safeParse({ name: '   ', kind: 'draining' }).success).toBe(
      false,
    );
    expect(
      CreateActivityTemplateSchema.safeParse({
        name: 'Walk',
        kind: 'restorative',
        defaultImpact: 6,
      }).success,
    ).toBe(false);

    // Ad-hoc completed log requires name, kind, impactLevel
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        impactLevel: 3,
      }).success,
    ).toBe(true);
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
      }).success,
    ).toBe(false);

    // endedAt without startedAt or endedAt < startedAt must fail
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        impactLevel: 3,
        endedAt: '2026-12-30T02:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        impactLevel: 3,
        startedAt: '2026-12-30T03:00:00.000Z',
        endedAt: '2026-12-30T02:00:00.000Z',
      }).success,
    ).toBe(false);

    // Start activity does not require impactLevel
    expect(
      StartActivityLogSchema.safeParse({ activityName: 'Reading', kind: 'restorative' }).success,
    ).toBe(true);

    // Finish activity requires impactLevel 1-5 and valid time ordering
    expect(FinishActivityLogSchema.safeParse({ impactLevel: 4 }).success).toBe(true);
    expect(
      FinishActivityLogSchema.safeParse({
        impactLevel: 4,
        startedAt: '2026-12-30T03:00:00.000Z',
        endedAt: '2026-12-30T02:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('validates daily factor template and daily context schemas', () => {
    expect(CreateDailyFactorTemplateSchema.safeParse({ name: 'Illness' }).success).toBe(true);
    expect(CreateDailyFactorTemplateSchema.safeParse({ name: '  ' }).success).toBe(false);
    expect(CreateDailyContextEntrySchema.safeParse({ label: 'Head cold' }).success).toBe(true);
    expect(CreateDailyContextEntrySchema.safeParse({}).success).toBe(false);
  });
});
