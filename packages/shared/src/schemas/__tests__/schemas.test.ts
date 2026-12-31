import { describe, expect, it } from 'vitest';
import {
  ActivityCheckInInputSchema,
  ApiErrorEnvelopeSchema,
  CHRONOLOGY_ISSUE_CODE_VALUES,
  ChronologyCheckQuerySchema,
  ConvertUpcomingEventSchema,
  CreateActivityLogSchema,
  CreateActivityTemplateSchema,
  CreateDailyContextEntrySchema,
  CreateDailyFactorTemplateSchema,
  CreateFatigueEntrySchema,
  CreateUpcomingEventSchema,
  ExportCsvQuerySchema,
  ExportDateRangeQuerySchema,
  ExportJsonSnapshotSchema,
  FinishActivityLogSchema,
  HealthResponseSchema,
  IsoDateSchema,
  ListActivityLogsQuerySchema,
  ListFatigueEntriesQuerySchema,
  LocalTime24hSchema,
  NewActivityCheckInInputSchema,
  StartActivityLogSchema,
  TimelineQuerySchema,
  UpdateActivityLogSchema,
  UpdateFatigueEntrySchema,
  UpdateSettingsSchema,
  UpdateUpcomingEventSchema,
  UserSettingsSchema,
  nzDateAndTimeToIso,
} from '../../index.js';

const SAMPLE_UUID_1 = '11111111-1111-4111-8111-111111111111';
const SAMPLE_UUID_2 = '22222222-2222-4222-8222-222222222222';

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

    // timeOfDay, isCrashFlare, and crashOnly are removed from fatigue schemas
    expect('timeOfDay' in CreateFatigueEntrySchema.shape).toBe(false);
    expect('isCrashFlare' in CreateFatigueEntrySchema.shape).toBe(false);
    expect('timeOfDay' in UpdateFatigueEntrySchema.shape).toBe(false);
    expect('isCrashFlare' in UpdateFatigueEntrySchema.shape).toBe(false);
    expect('crashOnly' in ListFatigueEntriesQuerySchema.shape).toBe(false);
    expect('timeOfDay' in NewActivityCheckInInputSchema.shape).toBe(false);
    expect('isCrashFlare' in NewActivityCheckInInputSchema.shape).toBe(false);
    expect('timeOfDay' in CreateActivityLogSchema.shape).toBe(false);
    expect('timeOfDay' in FinishActivityLogSchema.shape).toBe(false);
    expect('timeOfDay' in UpdateActivityLogSchema.shape).toBe(false);
    expect(CHRONOLOGY_ISSUE_CODE_VALUES).not.toContain('activity_time_of_day_mismatch');
    expect(CHRONOLOGY_ISSUE_CODE_VALUES).not.toContain('fatigue_time_of_day_mismatch');

    // occurredAt same-day Pacific/Auckland validation
    expect(
      CreateFatigueEntrySchema.safeParse({
        fatigueLevel: 5,
        entryDate: '2026-12-30',
        occurredAt: nzDateAndTimeToIso('2026-12-30', '09:15'),
      }).success,
    ).toBe(true);
    expect(
      CreateFatigueEntrySchema.safeParse({
        fatigueLevel: 5,
        entryDate: '2026-12-30',
        occurredAt: null,
      }).success,
    ).toBe(true);
    expect(
      CreateFatigueEntrySchema.safeParse({
        fatigueLevel: 5,
        entryDate: '2026-12-30',
        occurredAt: nzDateAndTimeToIso('2026-12-29', '23:30'),
      }).success,
    ).toBe(false);

    expect(
      UpdateFatigueEntrySchema.safeParse({
        entryDate: '2026-12-30',
        occurredAt: nzDateAndTimeToIso('2026-12-30', '14:00'),
      }).success,
    ).toBe(true);
    expect(
      UpdateFatigueEntrySchema.safeParse({
        entryDate: '2026-12-30',
        occurredAt: nzDateAndTimeToIso('2026-12-31', '00:15'),
      }).success,
    ).toBe(false);
    expect(UpdateFatigueEntrySchema.safeParse({ occurredAt: null }).success).toBe(true);

    // Inline check-in occurredAt must match activityDate when provided
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Walk',
        kind: 'draining',
        activityDate: '2026-12-30',
        endFatigueCheckIn: {
          mode: 'new',
          fatigueLevel: 6,
          occurredAt: nzDateAndTimeToIso('2026-12-31', '09:00'),
        },
      }).success,
    ).toBe(false);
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

  it('validates ActivityCheckInInput discriminated union', () => {
    expect(ActivityCheckInInputSchema.safeParse({ mode: 'new', fatigueLevel: 6 }).success).toBe(
      true,
    );
    expect(
      ActivityCheckInInputSchema.safeParse({
        mode: 'new',
        fatigueLevel: 8,
        notes: 'High fatigue',
      }).success,
    ).toBe(true);
    expect(ActivityCheckInInputSchema.safeParse({ mode: 'new', fatigueLevel: 11 }).success).toBe(
      false,
    );
    expect(
      ActivityCheckInInputSchema.safeParse({
        mode: 'existing',
        fatigueEntryId: SAMPLE_UUID_1,
      }).success,
    ).toBe(true);
    expect(
      ActivityCheckInInputSchema.safeParse({
        mode: 'existing',
        fatigueEntryId: 'not-a-uuid',
      }).success,
    ).toBe(false);
  });

  it('validates activity template and log schemas for Phase 1.5 (expected outcomes & linked check-ins)', () => {
    // Supports draining, restorative, and neutral expected outcomes without defaultImpact
    expect(
      CreateActivityTemplateSchema.safeParse({
        name: '  Grocery shopping  ',
        kind: 'draining',
        category: 'Errands',
      }).success,
    ).toBe(true);
    expect(
      CreateActivityTemplateSchema.safeParse({
        name: 'Light reading',
        kind: 'neutral',
        defaultDurationMinutes: 30,
      }).success,
    ).toBe(true);
    expect(CreateActivityTemplateSchema.safeParse({ name: '   ', kind: 'draining' }).success).toBe(
      false,
    );

    // Completed log requires endFatigueCheckIn (new or existing)
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      }).success,
    ).toBe(true);
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'neutral',
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_2 },
      }).success,
    ).toBe(true);
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
      }).success,
    ).toBe(false);

    // Same existing fatigueEntryId for start and end must fail
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
      }).success,
    ).toBe(false);

    // endedAt without startedAt or endedAt < startedAt must fail
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        endedAt: '2026-12-30T02:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Errands',
        kind: 'draining',
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        startedAt: '2026-12-30T03:00:00.000Z',
        endedAt: '2026-12-30T02:00:00.000Z',
      }).success,
    ).toBe(false);

    // Start activity supports optional startFatigueCheckIn and requires no end check-in
    expect(
      StartActivityLogSchema.safeParse({
        activityName: 'Reading',
        kind: 'neutral',
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
      }).success,
    ).toBe(true);

    // Finish activity requires endFatigueCheckIn and valid time ordering
    expect(
      FinishActivityLogSchema.safeParse({
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      }).success,
    ).toBe(true);
    expect(FinishActivityLogSchema.safeParse({}).success).toBe(false);
    expect(
      FinishActivityLogSchema.safeParse({
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
      }).success,
    ).toBe(false);
    expect(
      FinishActivityLogSchema.safeParse({
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        startedAt: '2026-12-30T03:00:00.000Z',
        endedAt: '2026-12-30T02:00:00.000Z',
      }).success,
    ).toBe(false);

    // PATCH allows clearing startFatigueCheckIn to null, but rejects clearing endFatigueCheckIn to null
    expect(UpdateActivityLogSchema.safeParse({ startFatigueCheckIn: null }).success).toBe(true);
    expect(UpdateActivityLogSchema.safeParse({ endFatigueCheckIn: null }).success).toBe(false);

    // Stage 2 retired temporary needsMigration query parameter
    expect('needsMigration' in ListActivityLogsQuerySchema.shape).toBe(false);
  });

  it('validates Phase 1.6 estimated times, single-day Pacific/Auckland bounds, no manual duration, and chronology check query', () => {
    // Manual durationMinutes is no longer accepted on activity log write schemas
    expect('durationMinutes' in CreateActivityLogSchema.shape).toBe(false);
    expect('durationMinutes' in FinishActivityLogSchema.shape).toBe(false);
    expect('durationMinutes' in UpdateActivityLogSchema.shape).toBe(false);

    // timesAreEstimated requires startedAt on create
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Walk',
        kind: 'draining',
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
        timesAreEstimated: true,
      }).success,
    ).toBe(false);
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Walk',
        kind: 'draining',
        activityDate: '2026-12-30',
        startedAt: '2026-12-30T01:00:00.000Z', // 14:00 NZDT on 2026-12-30
        endedAt: '2026-12-30T01:45:00.000Z', // 14:45 NZDT on 2026-12-30
        timesAreEstimated: true,
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      }).success,
    ).toBe(true);

    // Midnight-crossing timestamps in Pacific/Auckland (23:30 NZDT on 2026-12-30 -> 00:30 NZDT on 2026-12-31) must fail
    expect(
      CreateActivityLogSchema.safeParse({
        activityName: 'Late night task',
        kind: 'draining',
        activityDate: '2026-12-30',
        startedAt: '2026-12-30T10:30:00.000Z', // 23:30 NZDT Dec 30
        endedAt: '2026-12-30T11:30:00.000Z', // 00:30 NZDT Dec 31
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      }).success,
    ).toBe(false);

    // Timestamp outside activityDate must fail
    expect(
      FinishActivityLogSchema.safeParse({
        activityDate: '2026-12-30',
        startedAt: '2026-12-30T10:30:00.000Z', // 23:30 NZDT Dec 30
        endedAt: '2026-12-30T11:30:00.000Z', // 00:30 NZDT Dec 31
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      }).success,
    ).toBe(false);

    // PATCH rejects timesAreEstimated: true when clearing startedAt to null
    expect(
      UpdateActivityLogSchema.safeParse({
        startedAt: null,
        timesAreEstimated: true,
      }).success,
    ).toBe(false);

    // ChronologyCheckQuerySchema validates from <= to
    expect(ChronologyCheckQuerySchema.safeParse({}).success).toBe(true);
    expect(
      ChronologyCheckQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success,
    ).toBe(true);
    expect(
      ChronologyCheckQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' }).success,
    ).toBe(false);
  });

  it('validates daily factor template and daily context schemas', () => {
    expect(CreateDailyFactorTemplateSchema.safeParse({ name: 'Illness' }).success).toBe(true);
    expect(CreateDailyFactorTemplateSchema.safeParse({ name: '  ' }).success).toBe(false);
    expect(CreateDailyContextEntrySchema.safeParse({ label: 'Head cold' }).success).toBe(true);
    expect(CreateDailyContextEntrySchema.safeParse({}).success).toBe(false);
  });

  it('validates Phase 2 strictly single-day upcoming event and conversion schemas', () => {
    // 24-hour local time validation
    expect(LocalTime24hSchema.safeParse('00:00').success).toBe(true);
    expect(LocalTime24hSchema.safeParse('09:30').success).toBe(true);
    expect(LocalTime24hSchema.safeParse('23:59').success).toBe(true);
    expect(LocalTime24hSchema.safeParse('24:00').success).toBe(false);
    expect(LocalTime24hSchema.safeParse('9:30').success).toBe(false);
    expect(LocalTime24hSchema.safeParse('12:60').success).toBe(false);

    // Strictly single-day CreateUpcomingEventSchema (no endDate, no expectedImpact)
    expect('endDate' in CreateUpcomingEventSchema.shape).toBe(false);
    expect('expectedImpact' in CreateUpcomingEventSchema.shape).toBe(false);
    expect(
      CreateUpcomingEventSchema.safeParse({
        title: 'Dentist appointment',
        eventDate: '2027-01-05',
        startTime: '10:30',
        kind: 'draining',
      }).success,
    ).toBe(true);
    expect(
      CreateUpcomingEventSchema.safeParse({
        title: '  ',
        eventDate: '2027-01-05',
      }).success,
    ).toBe(false);

    // UpdateUpcomingEventSchema forbids setting status directly to 'converted'
    expect(UpdateUpcomingEventSchema.safeParse({ status: 'cancelled' }).success).toBe(true);
    expect(UpdateUpcomingEventSchema.safeParse({ status: 'completed_without_log' }).success).toBe(
      true,
    );
    expect(UpdateUpcomingEventSchema.safeParse({ status: 'converted' }).success).toBe(false);

    // ConvertUpcomingEventSchema requires endFatigueCheckIn, omits manual durationMinutes, and validates times/check-ins
    expect('durationMinutes' in ConvertUpcomingEventSchema.shape).toBe(false);
    expect(ConvertUpcomingEventSchema.safeParse({}).success).toBe(false);
    expect(
      ConvertUpcomingEventSchema.safeParse({
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      }).success,
    ).toBe(true);
    expect(
      ConvertUpcomingEventSchema.safeParse({
        startFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: SAMPLE_UUID_1 },
      }).success,
    ).toBe(false);
    expect(
      ConvertUpcomingEventSchema.safeParse({
        activityDate: '2026-12-30',
        startedAt: nzDateAndTimeToIso('2026-12-30', '23:30'),
        endedAt: nzDateAndTimeToIso('2026-12-31', '00:15'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
      }).success,
    ).toBe(false);
    expect(
      ConvertUpcomingEventSchema.safeParse({
        startedAt: null,
        timesAreEstimated: true,
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      }).success,
    ).toBe(false);
    expect(
      ConvertUpcomingEventSchema.safeParse({
        startedAt: null,
        endedAt: nzDateAndTimeToIso('2026-12-30', '14:00'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
      }).success,
    ).toBe(false);
  });

  it('validates Phase 3 timeline and one-way export schemas', () => {
    // TimelineQuerySchema
    expect(TimelineQuerySchema.safeParse({}).success).toBe(true);
    expect(TimelineQuerySchema.safeParse({ from: '2026-12-28', to: '2027-01-03' }).success).toBe(
      true,
    );
    expect(TimelineQuerySchema.safeParse({ from: '2027-01-03', to: '2026-12-28' }).success).toBe(
      false,
    );

    // ExportDateRangeQuerySchema & ExportCsvQuerySchema
    expect(ExportDateRangeQuerySchema.safeParse({}).success).toBe(true);
    expect(
      ExportDateRangeQuerySchema.safeParse({ from: '2027-01-05', to: '2027-01-01' }).success,
    ).toBe(false);

    expect(ExportCsvQuerySchema.safeParse({ dataset: 'fatigue_entries' }).success).toBe(true);
    expect(ExportCsvQuerySchema.safeParse({ dataset: 'activity_logs' }).success).toBe(true);
    expect(ExportCsvQuerySchema.safeParse({ dataset: 'daily_context_entries' }).success).toBe(true);
    expect(ExportCsvQuerySchema.safeParse({ dataset: 'upcoming_events' }).success).toBe(true);
    expect(ExportCsvQuerySchema.safeParse({ dataset: 'daily_summary' }).success).toBe(false);
    expect(
      ExportCsvQuerySchema.safeParse({
        dataset: 'fatigue_entries',
        from: '2027-01-05',
        to: '2027-01-01',
      }).success,
    ).toBe(false);

    // ExportJsonSnapshotSchema
    expect(
      ExportJsonSnapshotSchema.safeParse({
        schemaVersion: 1,
        exportedAt: '2027-01-01T00:00:00.000Z',
        timezone: 'Pacific/Auckland',
        locale: 'en-NZ',
        dateRange: { from: null, to: null },
        settings: { theme: 'light', updatedAt: '2027-01-01T00:00:00.000Z' },
        activityTemplates: [],
        dailyFactorTemplates: [],
        fatigueEntries: [],
        activityLogs: [],
        dailyContextEntries: [],
        upcomingEvents: [],
      }).success,
    ).toBe(true);
  });
});
