import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { nzDateAndTimeToIso, type TimelineDay } from '@fatigue/shared';
import { TimelineDayChart } from '../TimelineDayChart';

const BASE_CREATED = '2026-12-30T00:00:00.000Z';

function buildRichDay(): TimelineDay {
  return {
    date: '2026-12-30',
    dailyContext: [
      {
        id: 'ctx-1',
        entryDate: '2026-12-30',
        factorTemplateId: null,
        label: 'Illness',
        notes: 'Head cold',
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
    ],
    fatigueEntries: [
      {
        id: 'f-1',
        entryDate: '2026-12-30',
        recordedAt: BASE_CREATED,
        occurredAt: nzDateAndTimeToIso('2026-12-30', '09:30'),
        fatigueLevel: 4,
        notes: 'Morning check-in',
        linkedActivities: [{ activityLogId: 'a-1', activityName: 'Grocery run', role: 'start' }],
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
      {
        id: 'f-2',
        entryDate: '2026-12-30',
        recordedAt: BASE_CREATED,
        occurredAt: nzDateAndTimeToIso('2026-12-30', '10:45'),
        fatigueLevel: 7,
        notes: 'Tired afterwards',
        linkedActivities: [{ activityLogId: 'a-1', activityName: 'Grocery run', role: 'end' }],
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
      {
        id: 'f-untimed',
        entryDate: '2026-12-30',
        recordedAt: BASE_CREATED,
        occurredAt: null,
        fatigueLevel: 5,
        notes: 'Retro untimed check-in',
        linkedActivities: [],
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
    ],
    activities: [
      {
        id: 'a-1',
        status: 'completed',
        activityDate: '2026-12-30',
        startedAt: nzDateAndTimeToIso('2026-12-30', '09:30'),
        endedAt: nzDateAndTimeToIso('2026-12-30', '10:45'),
        timesAreEstimated: true,
        activityTemplateId: null,
        activityName: 'Grocery run',
        kind: 'draining',
        category: 'Errands',
        startFatigueEntryId: 'f-1',
        endFatigueEntryId: 'f-2',
        startFatigueEntry: {
          id: 'f-1',
          entryDate: '2026-12-30',
          recordedAt: BASE_CREATED,
          occurredAt: nzDateAndTimeToIso('2026-12-30', '09:30'),
          fatigueLevel: 4,
          notes: 'Morning check-in',
        },
        endFatigueEntry: {
          id: 'f-2',
          entryDate: '2026-12-30',
          recordedAt: BASE_CREATED,
          occurredAt: nzDateAndTimeToIso('2026-12-30', '10:45'),
          fatigueLevel: 7,
          notes: 'Tired afterwards',
        },
        durationMinutes: 75,
        notes: 'Crowded aisles',
        sourceEventId: null,
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
      {
        id: 'a-pin',
        status: 'completed',
        activityDate: '2026-12-30',
        startedAt: nzDateAndTimeToIso('2026-12-30', '14:00'),
        endedAt: null,
        timesAreEstimated: false,
        activityTemplateId: null,
        activityName: 'Short stretch',
        kind: 'restorative',
        category: 'Rest',
        startFatigueEntryId: null,
        endFatigueEntryId: 'f-2',
        startFatigueEntry: null,
        endFatigueEntry: {
          id: 'f-2',
          entryDate: '2026-12-30',
          recordedAt: BASE_CREATED,
          occurredAt: nzDateAndTimeToIso('2026-12-30', '10:45'),
          fatigueLevel: 7,
          notes: null,
        },
        durationMinutes: null,
        notes: null,
        sourceEventId: null,
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
      {
        id: 'a-untimed',
        status: 'completed',
        activityDate: '2026-12-30',
        startedAt: null,
        endedAt: null,
        timesAreEstimated: false,
        activityTemplateId: null,
        activityName: 'Fold laundry',
        kind: 'neutral',
        category: null,
        startFatigueEntryId: null,
        endFatigueEntryId: 'f-untimed',
        startFatigueEntry: null,
        endFatigueEntry: {
          id: 'f-untimed',
          entryDate: '2026-12-30',
          recordedAt: BASE_CREATED,
          occurredAt: null,
          fatigueLevel: 5,
          notes: null,
        },
        durationMinutes: null,
        notes: 'Done sometime in afternoon',
        sourceEventId: null,
        createdAt: BASE_CREATED,
        updatedAt: BASE_CREATED,
      },
    ],
    upcomingEvents: [],
  };
}

describe('TimelineDayChart component', () => {
  it('renders 05:00–22:00 default window with Full 24h toggle, horizontal track headers, visible activity & pin labels, hover crosshair/tooltips, and untimed strip', () => {
    const onSwitchToList = vi.fn();
    render(
      <TimelineDayChart
        day={buildRichDay()}
        todayNz="2026-12-30"
        onSwitchToList={onSwitchToList}
      />,
    );

    expect(screen.getByTestId('timeline-day-chart')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-fatigue-header')).toHaveTextContent('Fatigue (1–10)');
    expect(screen.getByTestId('timeline-chart-activities-header')).toHaveTextContent('Activities');
    expect(screen.getByTestId('timeline-chart-zone-low')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-zone-mid')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-zone-high')).toBeInTheDocument();

    // Default daytime 05:00–22:00 axis with 1-hour ticks
    expect(screen.getByTestId('timeline-chart-range-daytime')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('timeline-chart-range-full24h')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('timeline-chart-x-tick-5')).toHaveTextContent('05:00');
    expect(screen.getByTestId('timeline-chart-x-tick-12')).toHaveTextContent('12:00');
    expect(screen.getByTestId('timeline-chart-x-tick-22')).toHaveTextContent('22:00');
    expect(screen.queryByTestId('timeline-chart-x-tick-0')).not.toBeInTheDocument();
    expect(screen.queryByTestId('timeline-chart-x-tick-24')).not.toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-y-tick-1')).toHaveTextContent('1');
    expect(screen.getByTestId('timeline-chart-y-tick-10')).toHaveTextContent('10');

    // Daily context badge
    expect(screen.getByTestId('timeline-chart-context-badge-ctx-1')).toHaveTextContent(
      'Illness— Head cold',
    );

    // Timed fatigue curve & points (no score text elements inside fatigue point groups)
    expect(screen.getByTestId('timeline-chart-fatigue-line')).toBeInTheDocument();
    const point1 = screen.getByTestId('timeline-chart-fatigue-point-f-1');
    const point2 = screen.getByTestId('timeline-chart-fatigue-point-f-2');
    expect(point1).toBeInTheDocument();
    expect(point2).toBeInTheDocument();
    expect(point1.querySelector('text')).toBeNull();
    expect(point2.querySelector('text')).toBeNull();
    expect(screen.queryByTestId('timeline-chart-fatigue-point-f-untimed')).not.toBeInTheDocument();

    // Activity span bar (with dashed estimated stroke) + always-visible label + vertical band + pin with visible label
    const bar = screen.getByTestId('timeline-chart-activity-bar-a-1');
    expect(bar).toHaveAttribute('data-estimated', 'true');
    expect(screen.getByTestId('timeline-chart-activity-rect-a-1')).toHaveAttribute(
      'stroke-dasharray',
      '4 3',
    );
    expect(screen.getByTestId('timeline-chart-activity-label-a-1').textContent).toBe(
      'Grocery run (est.)',
    );
    expect(screen.getByTestId('timeline-chart-activity-band-a-1')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-activity-pin-a-pin')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-activity-label-a-pin').textContent).toBe(
      'Short stretch',
    );
    expect(screen.queryByTestId('timeline-chart-activity-bar-a-untimed')).not.toBeInTheDocument();

    // Hover fatigue point -> vertical crosshair + rich tooltip
    fireEvent.mouseEnter(point2);
    expect(screen.getByTestId('timeline-chart-crosshair')).toBeInTheDocument();
    const fatigueTooltip = screen.getByTestId('timeline-chart-tooltip');
    expect(fatigueTooltip).toHaveTextContent('Fatigue 7');
    expect(fatigueTooltip).toHaveTextContent('10:45');
    expect(fatigueTooltip).toHaveTextContent('End · Grocery run');
    expect(fatigueTooltip).toHaveTextContent('Tired afterwards');

    // Hover activity bar -> vertical crosshair + rich tooltip
    fireEvent.mouseEnter(bar);
    expect(screen.getByTestId('timeline-chart-crosshair')).toBeInTheDocument();
    const activityTooltip = screen.getByTestId('timeline-chart-tooltip');
    expect(activityTooltip).toHaveTextContent('Grocery run');
    expect(activityTooltip).toHaveTextContent('− Draining');
    expect(activityTooltip).toHaveTextContent('~09:30–10:45');
    expect(activityTooltip).toHaveTextContent('est.');
    expect(activityTooltip).toHaveTextContent('75m');
    expect(activityTooltip).toHaveTextContent('Fatigue 4 → 7 (+3)');
    expect(activityTooltip).toHaveTextContent('Errands');
    expect(activityTooltip).toHaveTextContent('Crowded aisles');

    // Toggle to Full 24h -> shows 00:00..24:00
    fireEvent.click(screen.getByTestId('timeline-chart-range-full24h'));
    expect(screen.getByTestId('timeline-chart-range-full24h')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('timeline-chart-x-tick-0')).toHaveTextContent('00:00');
    expect(screen.getByTestId('timeline-chart-x-tick-24')).toHaveTextContent('24:00');

    // Untimed entries strip & switch-to-list action
    const untimedStrip = screen.getByTestId('timeline-chart-untimed-strip');
    expect(untimedStrip).toHaveTextContent('Untimed entries (2)');
    expect(screen.getByTestId('timeline-chart-untimed-fatigue-f-untimed')).toHaveTextContent(
      'Fatigue 5',
    );
    expect(screen.getByTestId('timeline-chart-untimed-activity-a-untimed')).toHaveTextContent(
      'Fold laundry',
    );
    fireEvent.click(screen.getByTestId('timeline-chart-switch-to-list'));
    expect(onSwitchToList).toHaveBeenCalledTimes(1);
  });

  it('auto-expands the daytime window when entries occur before 05:00 or after 22:00', () => {
    const day: TimelineDay = {
      date: '2026-12-30',
      dailyContext: [],
      fatigueEntries: [
        {
          id: 'f-early',
          entryDate: '2026-12-30',
          recordedAt: BASE_CREATED,
          occurredAt: nzDateAndTimeToIso('2026-12-30', '04:15'),
          fatigueLevel: 3,
          notes: null,
          linkedActivities: [],
          createdAt: BASE_CREATED,
          updatedAt: BASE_CREATED,
        },
        {
          id: 'f-late',
          entryDate: '2026-12-30',
          recordedAt: BASE_CREATED,
          occurredAt: nzDateAndTimeToIso('2026-12-30', '22:30'),
          fatigueLevel: 8,
          notes: null,
          linkedActivities: [],
          createdAt: BASE_CREATED,
          updatedAt: BASE_CREATED,
        },
      ],
      activities: [],
      upcomingEvents: [],
    };

    render(<TimelineDayChart day={day} todayNz="2026-12-30" onSwitchToList={() => undefined} />);

    expect(screen.getByTestId('timeline-chart-expanded-badge')).toHaveTextContent(
      'Showing 04:00–23:00',
    );
    expect(screen.getByTestId('timeline-chart-x-tick-4')).toHaveTextContent('04:00');
    expect(screen.getByTestId('timeline-chart-x-tick-23')).toHaveTextContent('23:00');
  });

  it('renders visible labels and staggers adjacent short activities onto distinct rows', () => {
    const endCheckIn = {
      id: 'f-end',
      entryDate: '2026-12-30',
      recordedAt: BASE_CREATED,
      occurredAt: nzDateAndTimeToIso('2026-12-30', '08:00'),
      fatigueLevel: 5,
      notes: null,
    };
    const day: TimelineDay = {
      date: '2026-12-30',
      dailyContext: [],
      fatigueEntries: [
        { ...endCheckIn, linkedActivities: [], createdAt: BASE_CREATED, updatedAt: BASE_CREATED },
      ],
      activities: [
        {
          id: 'short-1',
          status: 'completed',
          activityDate: '2026-12-30',
          startedAt: nzDateAndTimeToIso('2026-12-30', '07:00'),
          endedAt: nzDateAndTimeToIso('2026-12-30', '07:30'),
          timesAreEstimated: false,
          activityTemplateId: null,
          activityName: 'Morning walk',
          kind: 'draining',
          category: null,
          startFatigueEntryId: null,
          endFatigueEntryId: 'f-end',
          startFatigueEntry: null,
          endFatigueEntry: endCheckIn,
          durationMinutes: 30,
          notes: null,
          sourceEventId: null,
          createdAt: BASE_CREATED,
          updatedAt: BASE_CREATED,
        },
        {
          id: 'short-2',
          status: 'completed',
          activityDate: '2026-12-30',
          startedAt: nzDateAndTimeToIso('2026-12-30', '07:30'),
          endedAt: nzDateAndTimeToIso('2026-12-30', '08:00'),
          timesAreEstimated: false,
          activityTemplateId: null,
          activityName: 'Breakfast',
          kind: 'neutral',
          category: null,
          startFatigueEntryId: null,
          endFatigueEntryId: 'f-end',
          startFatigueEntry: null,
          endFatigueEntry: endCheckIn,
          durationMinutes: 30,
          notes: null,
          sourceEventId: null,
          createdAt: BASE_CREATED,
          updatedAt: BASE_CREATED,
        },
      ],
      upcomingEvents: [],
    };

    render(<TimelineDayChart day={day} todayNz="2026-12-30" onSwitchToList={() => undefined} />);

    const bar1 = screen.getByTestId('timeline-chart-activity-bar-short-1');
    const bar2 = screen.getByTestId('timeline-chart-activity-bar-short-2');
    expect(bar1).toHaveAttribute('data-label-placement', 'outside-right');
    expect(bar2).toHaveAttribute('data-label-placement', 'outside-right');
    expect(bar1.getAttribute('data-row')).not.toBe(bar2.getAttribute('data-row'));
    expect(screen.getByTestId('timeline-chart-activity-label-short-1').textContent).toBe(
      'Morning walk',
    );
    expect(screen.getByTestId('timeline-chart-activity-label-short-2').textContent).toBe(
      'Breakfast',
    );
  });

  it('renders an empty day neutrally on 05:00–22:00 without plotting zero values or an untimed strip', () => {
    render(
      <TimelineDayChart
        day={{
          date: '2026-12-31',
          dailyContext: [],
          fatigueEntries: [],
          activities: [],
          upcomingEvents: [],
        }}
        todayNz="2026-12-30"
        onSwitchToList={() => undefined}
      />,
    );

    expect(screen.getByTestId('timeline-chart-empty')).toHaveTextContent(
      'No timed entries logged for this day',
    );
    expect(screen.queryByTestId('timeline-chart-fatigue-line')).not.toBeInTheDocument();
    expect(screen.queryByTestId('timeline-chart-untimed-strip')).not.toBeInTheDocument();
    expect(screen.getByTestId('timeline-chart-x-tick-5')).toHaveTextContent('05:00');
    expect(screen.getByTestId('timeline-chart-x-tick-22')).toHaveTextContent('22:00');
  });
});
