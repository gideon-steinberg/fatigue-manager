import { describe, expect, it } from 'vitest';
import {
  nzDateAndTimeToIso,
  type ActivityLog,
  type FatigueEntry,
  type TimelineDay,
} from '@fatigue/shared';
import {
  buildHourTicks,
  buildTimelineDayChartModel,
  computeChartTimeWindow,
  isoToNzMinutesOfDay,
  layoutActivitySwimlane,
  packActivitySwimlane,
} from '../timelineDayChartModel';

const BASE_CREATED = '2026-12-30T00:00:00.000Z';

function makeFatigue(overrides: Partial<FatigueEntry> & { id: string }): FatigueEntry {
  return {
    entryDate: '2026-12-30',
    recordedAt: BASE_CREATED,
    occurredAt: null,
    fatigueLevel: 5,
    notes: null,
    linkedActivities: [],
    createdAt: BASE_CREATED,
    updatedAt: BASE_CREATED,
    ...overrides,
  };
}

function makeActivity(overrides: Partial<ActivityLog> & { id: string }): ActivityLog {
  return {
    status: 'completed',
    activityDate: '2026-12-30',
    startedAt: null,
    endedAt: null,
    timesAreEstimated: false,
    activityTemplateId: null,
    activityName: 'Sample activity',
    kind: 'draining',
    category: null,
    startFatigueEntryId: null,
    endFatigueEntryId: '00000000-0000-4000-8000-000000000099',
    startFatigueEntry: null,
    endFatigueEntry: {
      id: '00000000-0000-4000-8000-000000000099',
      entryDate: '2026-12-30',
      recordedAt: BASE_CREATED,
      occurredAt: null,
      fatigueLevel: 6,
      notes: null,
    },
    durationMinutes: null,
    notes: null,
    sourceEventId: null,
    createdAt: BASE_CREATED,
    updatedAt: BASE_CREATED,
    ...overrides,
  };
}

function makeEmptyDay(date = '2026-12-30'): TimelineDay {
  return {
    date,
    dailyContext: [],
    fatigueEntries: [],
    activities: [],
    upcomingEvents: [],
  };
}

describe('isoToNzMinutesOfDay (Pacific/Auckland DST-safe)', () => {
  it('converts NZDT, NZST, and UTC/NZ midnight boundary timestamps accurately', () => {
    // 2026-12-30 14:20 NZDT (UTC+13) -> 14*60 + 20 = 860
    expect(isoToNzMinutesOfDay('2026-12-30T01:20:00.000Z', '2026-12-30')).toBe(860);

    // 2026-06-15 14:20 NZST (UTC+12) -> 860
    expect(isoToNzMinutesOfDay('2026-06-15T02:20:00.000Z', '2026-06-15')).toBe(860);

    // 2026-12-30T11:30:00Z is 2026-12-31 00:30 NZDT -> 30 minutes on 2026-12-31
    expect(isoToNzMinutesOfDay('2026-12-30T11:30:00.000Z', '2026-12-31')).toBe(30);
    // Rejects mismatched calendar date
    expect(isoToNzMinutesOfDay('2026-12-30T11:30:00.000Z', '2026-12-30')).toBeNull();
  });

  it('handles NZST -> NZDT spring-forward day (2026-09-27, 23h day)', () => {
    const beforeJump = '2026-09-26T13:30:00.000Z'; // 2026-09-27 01:30 NZST
    const afterJump = '2026-09-26T14:30:00.000Z'; // 2026-09-27 03:30 NZDT
    expect(isoToNzMinutesOfDay(beforeJump, '2026-09-27')).toBe(90);
    expect(isoToNzMinutesOfDay(afterJump, '2026-09-27')).toBe(210);
  });

  it('handles NZDT -> NZST fall-back day (2026-04-05, 25h day) and preserves UTC order', () => {
    // 2026-04-04T13:45:00Z = 2026-04-05 02:45 NZDT (first 02:45)
    // 2026-04-04T14:15:00Z = 2026-04-05 02:15 NZST (second 02:15, 30 min later!)
    const first = makeFatigue({
      id: 'f-first',
      entryDate: '2026-04-05',
      occurredAt: '2026-04-04T13:45:00.000Z',
      fatigueLevel: 4,
    });
    const second = makeFatigue({
      id: 'f-second',
      entryDate: '2026-04-05',
      occurredAt: '2026-04-04T14:15:00.000Z',
      fatigueLevel: 6,
    });

    const model = buildTimelineDayChartModel({
      ...makeEmptyDay('2026-04-05'),
      fatigueEntries: [second, first],
    });

    expect(model.timedFatiguePoints.map((p) => p.entry.id)).toEqual(['f-first', 'f-second']);
    expect(model.timedFatiguePoints[0]?.minuteOfDay).toBe(165); // 02:45
    expect(model.timedFatiguePoints[1]?.minuteOfDay).toBe(135); // 02:15
  });

  it('returns null for invalid ISO strings', () => {
    expect(isoToNzMinutesOfDay('not-a-timestamp', '2026-12-30')).toBeNull();
  });
});

describe('computeChartTimeWindow & buildHourTicks (05:00–22:00 default + Full 24h)', () => {
  it('defaults daytime mode to 05:00–22:00 on empty and standard daytime days', () => {
    const emptyWindow = computeChartTimeWindow('daytime', [], []);
    expect(emptyWindow).toEqual({
      startMinute: 300,
      endMinute: 1320,
      startHour: 5,
      endHour: 22,
      expandedEarly: false,
      expandedLate: false,
    });

    const daytimeWindow = computeChartTimeWindow(
      'daytime',
      [
        {
          entry: makeFatigue({ id: 'f1' }),
          minuteOfDay: 375, // 06:15
          epochMs: 1,
          clockTime: '06:15',
        },
      ],
      [{ startMinute: 600, endMinute: 1230 }], // 10:00–20:30
    );
    expect(daytimeWindow).toEqual({
      startMinute: 300,
      endMinute: 1320,
      startHour: 5,
      endHour: 22,
      expandedEarly: false,
      expandedLate: false,
    });
  });

  it('auto-expands daytime mode to whole hours when entries fall before 05:00 or after 22:00', () => {
    const expandedWindow = computeChartTimeWindow(
      'daytime',
      [
        {
          entry: makeFatigue({ id: 'f-early' }),
          minuteOfDay: 255, // 04:15 -> expands start to 04:00
          epochMs: 1,
          clockTime: '04:15',
        },
      ],
      [{ startMinute: 1300, endMinute: 1360 }], // ends 22:40 -> expands end to 23:00
    );
    expect(expandedWindow).toEqual({
      startMinute: 240,
      endMinute: 1380,
      startHour: 4,
      endHour: 23,
      expandedEarly: true,
      expandedLate: true,
    });
  });

  it('returns fixed 00:00–24:00 in full24h mode', () => {
    const fullWindow = computeChartTimeWindow('full24h', [], []);
    expect(fullWindow).toEqual({
      startMinute: 0,
      endMinute: 1440,
      startHour: 0,
      endHour: 24,
      expandedEarly: false,
      expandedLate: false,
    });
  });

  it('uses 1-hour ticks when spacing >= 52px and 2-hour ticks when narrower', () => {
    // 1000 / 17 = 58.8px >= 52px -> hourly ticks 5..22
    const hourly = buildHourTicks(5, 22, 1000);
    expect(hourly).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);

    // 946 / 24 = 39.4px < 52px -> 2-hour ticks 0..24
    const twoHourly = buildHourTicks(0, 24, 946);
    expect(twoHourly).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]);
  });
});

describe('buildTimelineDayChartModel partitioning & exclusions', () => {
  it('separates timed vs untimed check-ins and activities and excludes in-progress activities', () => {
    const day: TimelineDay = {
      date: '2026-12-30',
      dailyContext: [
        {
          id: 'ctx-1',
          entryDate: '2026-12-30',
          factorTemplateId: null,
          label: 'Illness',
          notes: 'Mild cold',
          createdAt: BASE_CREATED,
          updatedAt: BASE_CREATED,
        },
      ],
      fatigueEntries: [
        makeFatigue({
          id: 'f-late',
          occurredAt: nzDateAndTimeToIso('2026-12-30', '18:00'),
          fatigueLevel: 7,
        }),
        makeFatigue({
          id: 'f-untimed',
          occurredAt: null,
          fatigueLevel: 5,
        }),
        makeFatigue({
          id: 'f-early',
          occurredAt: nzDateAndTimeToIso('2026-12-30', '09:15'),
          fatigueLevel: 3,
        }),
        makeFatigue({
          id: 'f-wrong-day',
          occurredAt: nzDateAndTimeToIso('2026-12-29', '23:00'),
          fatigueLevel: 8,
        }),
      ],
      activities: [
        makeActivity({
          id: 'act-span',
          activityName: 'Grocery shopping',
          startedAt: nzDateAndTimeToIso('2026-12-30', '10:00'),
          endedAt: nzDateAndTimeToIso('2026-12-30', '10:45'),
          durationMinutes: 45,
        }),
        makeActivity({
          id: 'act-pin',
          activityName: 'Quick phone call',
          kind: 'neutral',
          startedAt: nzDateAndTimeToIso('2026-12-30', '14:00'),
          endedAt: null,
        }),
        makeActivity({
          id: 'act-untimed',
          activityName: 'Laundry',
          startedAt: null,
          endedAt: null,
        }),
        makeActivity({
          id: 'act-in-progress',
          status: 'in_progress',
          activityName: 'Running task',
          startedAt: nzDateAndTimeToIso('2026-12-30', '15:00'),
          endedAt: null,
        }),
      ],
      upcomingEvents: [],
    };

    const model = buildTimelineDayChartModel(day);

    expect(model.dailyContext).toHaveLength(1);
    expect(model.timedFatiguePoints.map((p) => p.entry.id)).toEqual(['f-early', 'f-late']);
    expect(model.timedFatiguePoints[0]?.clockTime).toBe('09:15');
    expect(model.untimedFatigueEntries.map((e) => e.id)).toEqual(['f-untimed', 'f-wrong-day']);

    expect(model.timedActivities.map((a) => ({ id: a.log.id, shape: a.shape }))).toEqual([
      { id: 'act-span', shape: 'span' },
      { id: 'act-pin', shape: 'pin' },
    ]);
    expect(model.untimedActivities.map((a) => a.id)).toEqual(['act-untimed']);
    expect(model.hasTimedData).toBe(true);
    expect(model.hasUntimedEntries).toBe(true);
  });

  it('marks empty days cleanly with hasTimedData=false and swimlaneRowCount=1', () => {
    const model = buildTimelineDayChartModel(makeEmptyDay('2026-12-30'));
    expect(model.hasTimedData).toBe(false);
    expect(model.hasUntimedEntries).toBe(false);
    expect(model.timedFatiguePoints).toEqual([]);
    expect(model.timedActivities).toEqual([]);
    expect(model.swimlaneRowCount).toBe(1);
  });
});

describe('packActivitySwimlane row packing (minute space)', () => {
  it('places exact back-to-back spans onto the same row (row 0)', () => {
    const result = packActivitySwimlane([
      {
        log: makeActivity({ id: 'a1' }),
        shape: 'span',
        startMinute: 600, // 10:00
        endMinute: 645, // 10:45
        createdMs: 1,
      },
      {
        log: makeActivity({ id: 'a2' }),
        shape: 'span',
        startMinute: 645, // 10:45
        endMinute: 690, // 11:30
        createdMs: 2,
      },
    ]);

    expect(result.rowCount).toBe(1);
    expect(result.items.map((i) => ({ id: i.log.id, row: i.row }))).toEqual([
      { id: 'a1', row: 0 },
      { id: 'a2', row: 0 },
    ]);
  });

  it('stacks overlapping spans onto distinct rows and reuses freed rows later in the day', () => {
    const result = packActivitySwimlane([
      {
        log: makeActivity({ id: 'a1' }),
        shape: 'span',
        startMinute: 600, // 10:00-11:00
        endMinute: 660,
        createdMs: 1,
      },
      {
        log: makeActivity({ id: 'a2' }),
        shape: 'span',
        startMinute: 630, // 10:30-11:30 (overlaps a1)
        endMinute: 690,
        createdMs: 2,
      },
      {
        log: makeActivity({ id: 'a3' }),
        shape: 'span',
        startMinute: 645, // 10:45-11:15 (overlaps a1 & a2)
        endMinute: 675,
        createdMs: 3,
      },
      {
        log: makeActivity({ id: 'a4' }),
        shape: 'span',
        startMinute: 720, // 12:00-12:30 (after all -> reuses row 0)
        endMinute: 750,
        createdMs: 4,
      },
    ]);

    expect(result.rowCount).toBe(3);
    const rowById = new Map(result.items.map((i) => [i.log.id, i.row]));
    expect(rowById.get('a1')).toBe(0);
    expect(rowById.get('a2')).toBe(1);
    expect(rowById.get('a3')).toBe(2);
    expect(rowById.get('a4')).toBe(0);
  });

  it('stacks start-only pins onto a separate row when colliding with an active span', () => {
    const result = packActivitySwimlane([
      {
        log: makeActivity({ id: 'span-1' }),
        shape: 'span',
        startMinute: 600, // 10:00-11:00
        endMinute: 660,
        createdMs: 1,
      },
      {
        log: makeActivity({ id: 'pin-overlap' }),
        shape: 'pin',
        startMinute: 630, // 10:30
        endMinute: 630,
        createdMs: 2,
      },
      {
        log: makeActivity({ id: 'pin-separate' }),
        shape: 'pin',
        startMinute: 840, // 14:00
        endMinute: 840,
        createdMs: 3,
      },
    ]);

    expect(result.rowCount).toBe(2);
    const rowById = new Map(result.items.map((i) => [i.log.id, i.row]));
    expect(rowById.get('span-1')).toBe(0);
    expect(rowById.get('pin-overlap')).toBe(1);
    expect(rowById.get('pin-separate')).toBe(0);
  });
});

describe('layoutActivitySwimlane label-aware multi-row placement', () => {
  const defaultOpts = {
    plotWidthPx: 1020, // 60 px/hr across 05:00–22:00 (17h)
    windowStartMinute: 300,
    windowEndMinute: 1320,
  };

  it('places labels inside wide back-to-back spans and shares row 0 cleanly', () => {
    const layout = layoutActivitySwimlane(
      [
        {
          log: makeActivity({ id: 'tv', activityName: 'TV', kind: 'neutral' }),
          shape: 'span',
          startMinute: 600, // 10:00–12:00 (120px)
          endMinute: 720,
          row: 0,
        },
        {
          log: makeActivity({ id: 'nap', activityName: 'Nap', kind: 'restorative' }),
          shape: 'span',
          startMinute: 720, // 12:00–14:00 (120px)
          endMinute: 840,
          row: 0,
        },
      ],
      defaultOpts,
    );

    expect(layout.rowCount).toBe(1);
    expect(
      layout.items.map((i) => ({
        id: i.log.id,
        row: i.row,
        place: i.labelPlacement,
        label: i.labelText,
      })),
    ).toEqual([
      { id: 'tv', row: 0, place: 'inside', label: 'TV' },
      { id: 'nap', row: 0, place: 'inside', label: 'Nap' },
    ]);
  });

  it('staggers back-to-back short spans onto separate rows with outside-right labels so no label is hidden or overlaps', () => {
    const layout = layoutActivitySwimlane(
      [
        {
          log: makeActivity({ id: 's1', activityName: 'Morning walk', kind: 'draining' }),
          shape: 'span',
          startMinute: 420, // 07:00–07:30 (30px bar, ~105px label)
          endMinute: 450,
          row: 0,
        },
        {
          log: makeActivity({ id: 's2', activityName: 'Breakfast', kind: 'neutral' }),
          shape: 'span',
          startMinute: 450, // 07:30–08:00 (collides with s1's outside-right label)
          endMinute: 480,
          row: 0,
        },
        {
          log: makeActivity({ id: 's3', activityName: 'Shower', kind: 'draining' }),
          shape: 'span',
          startMinute: 480, // 08:00–08:25 (collides with s1 & s2 labels)
          endMinute: 505,
          row: 0,
        },
        {
          log: makeActivity({ id: 's4', activityName: 'Reading', kind: 'restorative' }),
          shape: 'span',
          startMinute: 720, // 12:00–12:30 (plenty of room -> reuses row 0)
          endMinute: 750,
          row: 0,
        },
      ],
      defaultOpts,
    );

    const byId = new Map(layout.items.map((i) => [i.log.id, i]));
    expect(byId.get('s1')?.labelPlacement).toBe('outside-right');
    expect(byId.get('s2')?.labelPlacement).toBe('outside-right');
    expect(byId.get('s3')?.labelPlacement).toBe('outside-right');
    expect(byId.get('s1')?.labelText).toBe('Morning walk');
    expect(byId.get('s2')?.labelText).toBe('Breakfast');
    expect(byId.get('s3')?.labelText).toBe('Shower');
    expect(byId.get('s4')?.labelText).toBe('Reading');
    expect(byId.get('s1')?.row).toBe(0);
    expect(byId.get('s2')?.row).toBe(1);
    expect(byId.get('s3')?.row).toBe(2);
    expect(byId.get('s4')?.row).toBe(0);
    expect(layout.rowCount).toBe(3);
  });

  it('flips external labels to outside-left near the right edge of the axis', () => {
    const layout = layoutActivitySwimlane(
      [
        {
          log: makeActivity({
            id: 'late-span',
            activityName: 'Evening stretch',
            kind: 'restorative',
          }),
          shape: 'span',
          startMinute: 1290, // 21:30–21:55
          endMinute: 1315,
          row: 0,
        },
        {
          log: makeActivity({ id: 'late-pin', activityName: 'Quick journal', kind: 'neutral' }),
          shape: 'pin',
          startMinute: 1305, // 21:45
          endMinute: 1305,
          row: 0,
        },
      ],
      defaultOpts,
    );

    const byId = new Map(layout.items.map((i) => [i.log.id, i]));
    expect(byId.get('late-span')?.labelPlacement).toBe('outside-left');
    expect(byId.get('late-pin')?.labelPlacement).toBe('outside-left');
    expect(byId.get('late-span')?.row).not.toBe(byId.get('late-pin')?.row);
  });
});
