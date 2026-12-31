import { describe, expect, it } from 'vitest';
import { nzDateAndTimeToIso, type ActivityLog, type FatigueEntry } from '@fatigue/shared';
import { evaluateChronologyIssues } from '../../services/chronologyCheck.js';

function makeFatigue(overrides: Partial<FatigueEntry> & { id: string }): FatigueEntry {
  const entryDate = overrides.entryDate ?? '2026-12-30';
  const recordedAt = overrides.recordedAt ?? nzDateAndTimeToIso(entryDate, '10:00');
  return {
    entryDate,
    recordedAt,
    timeOfDay: 'morning',
    fatigueLevel: 5,
    isCrashFlare: false,
    notes: null,
    linkedActivities: [],
    createdAt: recordedAt,
    updatedAt: recordedAt,
    ...overrides,
  };
}

function makeActivity(overrides: Partial<ActivityLog> & { id: string }): ActivityLog {
  const activityDate = overrides.activityDate ?? '2026-12-30';
  const createdAt = overrides.createdAt ?? nzDateAndTimeToIso(activityDate, '11:00');
  return {
    status: 'completed',
    activityDate,
    startedAt: nzDateAndTimeToIso(activityDate, '09:00'),
    endedAt: nzDateAndTimeToIso(activityDate, '10:00'),
    timesAreEstimated: false,
    timeOfDay: 'morning',
    activityTemplateId: null,
    activityName: 'Walk',
    kind: 'draining',
    category: 'Physical',
    startFatigueEntryId: null,
    endFatigueEntryId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    startFatigueEntry: null,
    endFatigueEntry: null,
    durationMinutes: 60,
    notes: null,
    sourceEventId: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

describe('evaluateChronologyIssues (Phase 1.6 unit tests)', () => {
  it('returns zero issues for clean back-to-back touching activities and valid linked check-ins', () => {
    const f1 = makeFatigue({
      id: '11111111-1111-4111-8111-111111111111',
      recordedAt: nzDateAndTimeToIso('2026-12-30', '09:00'),
      timeOfDay: 'morning',
      fatigueLevel: 4,
    });
    const f2 = makeFatigue({
      id: '22222222-2222-4222-8222-222222222222',
      recordedAt: nzDateAndTimeToIso('2026-12-30', '10:00'),
      timeOfDay: 'morning',
      fatigueLevel: 6,
    });
    const f3 = makeFatigue({
      id: '33333333-3333-4333-8333-333333333333',
      recordedAt: nzDateAndTimeToIso('2026-12-30', '11:00'),
      timeOfDay: 'morning',
      fatigueLevel: 5,
    });

    const a1 = makeActivity({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      activityName: 'Errands',
      startedAt: nzDateAndTimeToIso('2026-12-30', '09:00'),
      endedAt: nzDateAndTimeToIso('2026-12-30', '10:00'),
      startFatigueEntryId: f1.id,
      endFatigueEntryId: f2.id,
    });
    // Back-to-back touching activity (10:00–11:00) sharing f2 as start check-in
    const a2 = makeActivity({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      activityName: 'Quiet rest',
      kind: 'restorative',
      startedAt: nzDateAndTimeToIso('2026-12-30', '10:00'),
      endedAt: nzDateAndTimeToIso('2026-12-30', '11:00'),
      startFatigueEntryId: f2.id,
      endFatigueEntryId: f3.id,
    });

    const res = evaluateChronologyIssues({
      activities: [a1, a2],
      fatigueEntries: [f1, f2, f3],
    });
    expect(res.summary.totalIssues).toBe(0);
    expect(res.items).toEqual([]);
  });

  it('does not false-positive when logging an earlier-today activity retroactively with inline check-ins', () => {
    const loggedAt = nzDateAndTimeToIso('2026-12-30', '18:15');
    const inlineStart = makeFatigue({
      id: '11111111-1111-4111-8111-111111111111',
      entryDate: '2026-12-30',
      recordedAt: loggedAt,
      createdAt: loggedAt,
      timeOfDay: 'morning',
      fatigueLevel: 4,
    });
    const inlineEnd = makeFatigue({
      id: '22222222-2222-4222-8222-222222222222',
      entryDate: '2026-12-30',
      recordedAt: loggedAt,
      createdAt: loggedAt,
      timeOfDay: 'morning',
      fatigueLevel: 6,
    });
    const retroActivity = makeActivity({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      activityDate: '2026-12-30',
      startedAt: nzDateAndTimeToIso('2026-12-30', '09:00'),
      endedAt: nzDateAndTimeToIso('2026-12-30', '10:00'),
      timeOfDay: 'morning',
      createdAt: loggedAt,
      startFatigueEntryId: inlineStart.id,
      endFatigueEntryId: inlineEnd.id,
    });

    const res = evaluateChronologyIssues({
      activities: [retroActivity],
      fatigueEntries: [inlineStart, inlineEnd],
    });
    expect(res.summary.totalIssues).toBe(0);
  });

  it('handles early-morning night (01:00) to morning (09:00) without false ordering errors', () => {
    const loggedLater = nzDateAndTimeToIso('2026-12-31', '10:00');
    const startCheckIn = makeFatigue({
      id: '11111111-1111-4111-8111-111111111111',
      entryDate: '2026-12-30',
      recordedAt: loggedLater,
      timeOfDay: 'night',
    });
    const endCheckIn = makeFatigue({
      id: '22222222-2222-4222-8222-222222222222',
      entryDate: '2026-12-30',
      recordedAt: loggedLater,
      timeOfDay: 'morning',
    });
    const earlyActivity = makeActivity({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      activityDate: '2026-12-30',
      startedAt: nzDateAndTimeToIso('2026-12-30', '01:00'),
      endedAt: nzDateAndTimeToIso('2026-12-30', '06:00'),
      timeOfDay: 'night',
      startFatigueEntryId: startCheckIn.id,
      endFatigueEntryId: endCheckIn.id,
    });

    const res = evaluateChronologyIssues({
      activities: [earlyActivity],
      fatigueEntries: [startCheckIn, endCheckIn],
    });
    expect(res.summary.totalIssues).toBe(0);
  });

  it('detects start check-in after end check-in, date mismatches, time conflicts, overlaps, and time-of-day mismatches', () => {
    const lateStart = makeFatigue({
      id: '11111111-1111-4111-8111-111111111111',
      entryDate: '2026-12-30',
      recordedAt: nzDateAndTimeToIso('2026-12-30', '18:00'),
      timeOfDay: 'evening',
      fatigueLevel: 7,
    });
    const earlyEnd = makeFatigue({
      id: '22222222-2222-4222-8222-222222222222',
      entryDate: '2026-12-30',
      recordedAt: nzDateAndTimeToIso('2026-12-30', '09:30'),
      timeOfDay: 'morning',
      fatigueLevel: 4,
    });
    const wrongDayEnd = makeFatigue({
      id: '33333333-3333-4333-8333-333333333333',
      entryDate: '2026-12-29',
      recordedAt: nzDateAndTimeToIso('2026-12-29', '15:00'),
      timeOfDay: 'afternoon',
      fatigueLevel: 6,
    });
    const mismatchedStandalone = makeFatigue({
      id: '44444444-4444-4444-8444-444444444444',
      entryDate: '2026-12-30',
      recordedAt: nzDateAndTimeToIso('2026-12-30', '14:15'),
      timeOfDay: 'morning',
      fatigueLevel: 5,
    });

    const a1 = makeActivity({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      activityName: 'Physio',
      activityDate: '2026-12-30',
      startedAt: nzDateAndTimeToIso('2026-12-30', '10:00'),
      endedAt: nzDateAndTimeToIso('2026-12-30', '11:00'),
      timesAreEstimated: true,
      timeOfDay: 'evening', // disagrees with 10:00 morning
      startFatigueEntryId: lateStart.id,
      endFatigueEntryId: earlyEnd.id,
    });
    const a2 = makeActivity({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      activityName: 'Grocery run',
      activityDate: '2026-12-30',
      startedAt: nzDateAndTimeToIso('2026-12-30', '10:30'), // overlaps a1!
      endedAt: nzDateAndTimeToIso('2026-12-30', '11:30'),
      timeOfDay: 'morning',
      endFatigueEntryId: wrongDayEnd.id, // wrong date!
    });
    const a3LegacyMidnight = makeActivity({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      activityName: 'Legacy late movie',
      activityDate: '2026-12-28',
      startedAt: nzDateAndTimeToIso('2026-12-28', '23:00'),
      endedAt: nzDateAndTimeToIso('2026-12-29', '00:30'),
      timeOfDay: 'night',
      endFatigueEntryId: wrongDayEnd.id,
    });

    const res = evaluateChronologyIssues({
      activities: [a1, a2, a3LegacyMidnight],
      fatigueEntries: [lateStart, earlyEnd, wrongDayEnd, mismatchedStandalone],
    });

    const codes = new Set(res.items.map((i) => i.code));
    expect(codes.has('start_checkin_after_end_checkin')).toBe(true);
    expect(codes.has('checkin_date_mismatch')).toBe(true);
    expect(codes.has('checkin_time_conflicts_with_activity')).toBe(true);
    expect(codes.has('overlapping_activities')).toBe(true);
    expect(codes.has('activity_timestamp_date_mismatch')).toBe(true);
    expect(codes.has('activity_time_of_day_mismatch')).toBe(true);
    expect(codes.has('fatigue_time_of_day_mismatch')).toBe(true);

    // Estimated times context propagates on overlapping issue involving a1
    const overlapIssue = res.items.find((i) => i.code === 'overlapping_activities');
    expect(overlapIssue?.timesAreEstimated).toBe(true);
    expect(overlapIssue?.activities).toHaveLength(2);
  });
});
