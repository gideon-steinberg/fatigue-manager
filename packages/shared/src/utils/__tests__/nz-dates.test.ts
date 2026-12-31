import { describe, expect, it } from 'vitest';
import {
  APP_LOCALE,
  APP_TIMEZONE,
  addCalendarDays,
  computeDurationMinutes,
  deriveTimeOfDay,
  formatActivityTimeRange,
  formatDateHeader,
  formatDateLong,
  formatDateNumeric,
  formatDateShort,
  formatNumber,
  formatStartedAtLabel,
  formatTime24h,
  getNzDateString,
  getNzTimeParts,
  getStartOfNzWeek,
  isoToNzDateAndTime,
  nzDateAndTimeToIso,
} from '../../index.js';

describe('New Zealand timezone & locale constants', () => {
  it('uses Pacific/Auckland and en-NZ exclusively', () => {
    expect(APP_TIMEZONE).toBe('Pacific/Auckland');
    expect(APP_LOCALE).toBe('en-NZ');
  });
});

describe('DST-safe Pacific/Auckland date & time helpers', () => {
  it('handles UTC vs NZ midnight boundary correctly', () => {
    // 2026-12-30T11:30:00Z is 2026-12-31 00:30 NZDT (UTC+13)
    const justAfterNzMidnight = new Date('2026-12-30T11:30:00.000Z');
    expect(getNzDateString(justAfterNzMidnight)).toBe('2026-12-31');
    expect(formatTime24h(justAfterNzMidnight)).toBe('00:30');

    // 2026-12-30T10:59:00Z is 2026-12-30 23:59 NZDT (UTC+13)
    const justBeforeNzMidnight = new Date('2026-12-30T10:59:00.000Z');
    expect(getNzDateString(justBeforeNzMidnight)).toBe('2026-12-30');
    expect(formatTime24h(justBeforeNzMidnight)).toBe('23:59');
  });

  it('handles NZST -> NZDT spring-forward transition (2026-09-27, 23-hour day)', () => {
    // Last Sunday in September 2026: 2026-09-27 01:59 NZST (UTC+12) -> 03:00 NZDT (UTC+13)
    const beforeSpringForward = new Date('2026-09-26T13:59:00.000Z');
    const afterSpringForward = new Date('2026-09-26T14:00:00.000Z');

    expect(getNzDateString(beforeSpringForward)).toBe('2026-09-27');
    expect(getNzTimeParts(beforeSpringForward)).toMatchObject({
      year: 2026,
      month: 9,
      day: 27,
      hour: 1,
      minute: 59,
    });

    expect(getNzDateString(afterSpringForward)).toBe('2026-09-27');
    expect(getNzTimeParts(afterSpringForward)).toMatchObject({
      year: 2026,
      month: 9,
      day: 27,
      hour: 3,
      minute: 0,
    });

    expect(addCalendarDays('2026-09-27', 1)).toBe('2026-09-28');
    expect(addCalendarDays('2026-09-27', -1)).toBe('2026-09-26');
    expect(formatDateLong('2026-09-27')).toBe('27 Sept 2026');
  });

  it('handles NZDT -> NZST fall-back transition (2026-04-05, 25-hour day)', () => {
    // First Sunday in April 2026: 2026-04-05 02:59 NZDT (UTC+13) -> 02:00 NZST (UTC+12)
    const beforeFallBack = new Date('2026-04-04T13:59:00.000Z');
    const afterFallBack = new Date('2026-04-04T14:00:00.000Z');

    expect(getNzDateString(beforeFallBack)).toBe('2026-04-05');
    expect(getNzTimeParts(beforeFallBack)).toMatchObject({
      year: 2026,
      month: 4,
      day: 5,
      hour: 2,
      minute: 59,
    });

    expect(getNzDateString(afterFallBack)).toBe('2026-04-05');
    expect(getNzTimeParts(afterFallBack)).toMatchObject({
      year: 2026,
      month: 4,
      day: 5,
      hour: 2,
      minute: 0,
    });

    expect(addCalendarDays('2026-04-05', 1)).toBe('2026-04-06');
    expect(addCalendarDays('2026-04-05', -1)).toBe('2026-04-04');
    expect(formatDateLong('2026-04-05')).toBe('5 Apr 2026');
  });

  it('computes Monday-start NZ weeks', () => {
    // 2026-12-30 is a Wednesday
    expect(getStartOfNzWeek('2026-12-30')).toBe('2026-12-28');
    // 2026-12-28 is a Monday
    expect(getStartOfNzWeek('2026-12-28')).toBe('2026-12-28');
    // 2027-01-03 is a Sunday -> Monday of that week is 2026-12-28
    expect(getStartOfNzWeek('2027-01-03')).toBe('2026-12-28');
  });

  it('rejects invalid calendar dates in addCalendarDays', () => {
    expect(() => addCalendarDays('2026-02-30', 1)).toThrow(RangeError);
    expect(() => addCalendarDays('30-12-2026', 1)).toThrow(RangeError);
  });
});

describe('deriveTimeOfDay (Pacific/Auckland wall-clock)', () => {
  // Using NZDT (UTC+13) date 2026-12-30
  it('classifies all time-of-day boundary hours accurately', () => {
    expect(deriveTimeOfDay(new Date('2026-12-29T15:59:00.000Z'))).toBe('night'); // 04:59 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-29T16:00:00.000Z'))).toBe('morning'); // 05:00 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-29T22:59:00.000Z'))).toBe('morning'); // 11:59 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-29T23:00:00.000Z'))).toBe('afternoon'); // 12:00 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-30T03:59:00.000Z'))).toBe('afternoon'); // 16:59 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-30T04:00:00.000Z'))).toBe('evening'); // 17:00 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-30T07:59:00.000Z'))).toBe('evening'); // 20:59 NZDT
    expect(deriveTimeOfDay(new Date('2026-12-30T08:00:00.000Z'))).toBe('night'); // 21:00 NZDT
  });
});

describe('en-NZ formatting (day-first, never en-US)', () => {
  it('formats dates day-first and times in 24-hour NZ local time', () => {
    expect(formatDateHeader('2026-12-30')).toBe('Wed, 30 Dec');
    expect(formatDateShort('2026-12-30')).toBe('30 Dec');
    expect(formatDateLong('2026-12-30')).toBe('30 Dec 2026');
    expect(formatDateNumeric('2026-12-30')).toBe('30/12/2026');
    // 2026-12-30T01:20:00Z is 14:20 NZDT
    expect(formatTime24h('2026-12-30T01:20:00.000Z')).toBe('14:20');
    expect(formatStartedAtLabel('2026-12-30T01:20:00.000Z', '2026-12-30')).toBe('Started 14:20');
    expect(formatStartedAtLabel('2026-12-29T01:20:00.000Z', '2026-12-30')).toBe(
      'Started 29 Dec, 14:20',
    );
    expect(formatNumber(1234.5)).toBe('1,234.5');
    expect(
      formatActivityTimeRange('2026-12-30T01:00:00.000Z', '2026-12-30T02:30:00.000Z', false),
    ).toBe('14:00–15:30');
    expect(
      formatActivityTimeRange('2026-12-30T01:00:00.000Z', '2026-12-30T02:30:00.000Z', true),
    ).toBe('~14:00–15:30');
    expect(formatActivityTimeRange('2026-12-30T01:00:00.000Z', null, true)).toBe('~14:00');
    expect(formatActivityTimeRange(null, null, false)).toBeNull();
  });
});

describe('DST-safe NZ wall-clock conversions & duration calculation', () => {
  it('round-trips NZDT, NZST, and DST transition times accurately', () => {
    // NZDT (UTC+13)
    const nzdtIso = nzDateAndTimeToIso('2026-12-30', '14:20');
    expect(nzdtIso).toBe('2026-12-30T01:20:00.000Z');
    expect(isoToNzDateAndTime(nzdtIso)).toEqual({ date: '2026-12-30', time: '14:20' });

    // NZST (UTC+12)
    const nzstIso = nzDateAndTimeToIso('2026-06-15', '14:20');
    expect(nzstIso).toBe('2026-06-15T02:20:00.000Z');
    expect(isoToNzDateAndTime(nzstIso)).toEqual({ date: '2026-06-15', time: '14:20' });

    // Spring-forward day before jump (2026-09-27 01:30 NZST = UTC+12)
    const preSpringIso = nzDateAndTimeToIso('2026-09-27', '01:30');
    expect(preSpringIso).toBe('2026-09-26T13:30:00.000Z');
    expect(isoToNzDateAndTime(preSpringIso)).toEqual({ date: '2026-09-27', time: '01:30' });

    // Spring-forward day after jump (2026-09-27 03:30 NZDT = UTC+13)
    const postSpringIso = nzDateAndTimeToIso('2026-09-27', '03:30');
    expect(postSpringIso).toBe('2026-09-26T14:30:00.000Z');
    expect(isoToNzDateAndTime(postSpringIso)).toEqual({ date: '2026-09-27', time: '03:30' });
  });

  it('computes rounded duration with minimum 1 minute and rejects reversed ranges', () => {
    expect(computeDurationMinutes('2026-12-30T01:00:00.000Z', '2026-12-30T01:00:20.000Z')).toBe(1);
    expect(computeDurationMinutes('2026-12-30T01:00:00.000Z', '2026-12-30T01:45:00.000Z')).toBe(45);
    expect(() =>
      computeDurationMinutes('2026-12-30T02:00:00.000Z', '2026-12-30T01:00:00.000Z'),
    ).toThrow(RangeError);
  });
});
