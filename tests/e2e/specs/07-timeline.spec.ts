import { test, expect } from '../fixtures/test.js';

function getTodayNz(): string {
  const parts = new Intl.DateTimeFormat('en-NZ', {
    timeZone: 'Pacific/Auckland',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')!.value;
  const m = parts.find((p) => p.type === 'month')!.value;
  const d = parts.find((p) => p.type === 'day')!.value;
  return `${y}-${m}-${d}`;
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getStartOfWeekIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utcDay = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  const daysSinceMonday = (utcDay + 6) % 7;
  return addDaysIso(isoDate, -daysSinceMonday);
}

function nzDateTimeToIso(isoDate: string, hhmm: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const targetWallMs = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0, 0);
  const fmt = new Intl.DateTimeFormat('en-NZ', {
    timeZone: 'Pacific/Auckland',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const offsetAt = (ms: number) => {
    const parts = fmt.formatToParts(new Date(ms));
    const num = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)!.value);
    const nzWallMs = Date.UTC(
      num('year'),
      num('month') - 1,
      num('day'),
      num('hour'),
      num('minute'),
      num('second'),
    );
    return nzWallMs - ms;
  };
  const firstPass = targetWallMs - offsetAt(targetWallMs);
  return new Date(targetWallMs - offsetAt(firstPass)).toISOString();
}

test.describe('Phase 3 & 3.1 — Unified Timeline List & Single-Day Chart (FR-5.1, FR-5.2, FR-8)', () => {
  test('renders 7-Day Week & Day views with daily context, linked check-ins, untimed retro check-ins, estimated activities, active upcoming events, exclusions, and inline edits', async ({
    page,
    request,
  }) => {
    const todayNz = getTodayNz();
    const weekMonday = getStartOfWeekIso(todayNz);
    const weekTuesday = addDaysIso(weekMonday, 1);
    const weekWednesday = addDaysIso(weekMonday, 2);
    const weekSunday = addDaysIso(weekMonday, 6);

    // Seed reusable daily factor
    await request.post('/api/v1/daily-factor-templates', {
      data: { name: 'Illness', category: 'Health' },
    });

    // Monday: daily context + completed activity (estimated times + start/end fatigue check-ins) + untimed retro check-in
    const mondayContext = (await (
      await request.post('/api/v1/daily-context', {
        data: { entryDate: weekMonday, label: 'Illness', notes: 'Sore throat' },
      })
    ).json()) as { id: string };

    const mondayActRes = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Grocery shopping',
          kind: 'draining',
          category: 'Errands',
          activityDate: weekMonday,
          startedAt: nzDateTimeToIso(weekMonday, '10:00'),
          endedAt: nzDateTimeToIso(weekMonday, '10:45'),
          timesAreEstimated: true,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 4 },
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 7 },
          notes: 'Crowded store',
        },
      })
    ).json()) as { activity: { id: string; endFatigueEntryId: string } };

    const untimedRetro = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          entryDate: weekMonday,
          occurredAt: null,
          fatigueLevel: 5,
          notes: 'Untimed retro entry',
        },
      })
    ).json()) as { id: string };

    // Tuesday: intentionally empty/unlogged (must render neutrally without guilt cues or 0 values)

    // Wednesday: active upcoming event (included) + converted event (excluded) + cancelled event (excluded) + in-progress activity (excluded)
    const activeEvent = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Physio session',
          eventDate: weekWednesday,
          startTime: '15:00',
          kind: 'restorative',
        },
      })
    ).json()) as { id: string };

    const convertedEvent = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Converted dentist',
          eventDate: weekWednesday,
          startTime: '09:00',
          kind: 'draining',
        },
      })
    ).json()) as { id: string };
    await request.post(`/api/v1/events/${convertedEvent.id}/convert`, {
      data: {
        endedAt: nzDateTimeToIso(weekWednesday, '09:45'),
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
      },
    });

    const cancelledEvent = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Cancelled coffee',
          eventDate: weekWednesday,
          kind: 'neutral',
        },
      })
    ).json()) as { id: string };
    await request.patch(`/api/v1/events/${cancelledEvent.id}`, {
      data: { status: 'cancelled' },
    });

    await request.post('/api/v1/activity-logs/start', {
      data: {
        activityName: 'Active in-progress reading',
        kind: 'neutral',
        startedAt: nzDateTimeToIso(todayNz, '08:00'),
      },
    });

    // 1. Open /timeline -> defaults to 7-Day Week (Monday..Sunday)
    await page.goto('/timeline');
    await expect(page.getByTestId('timeline-mode-week')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`timeline-day-${weekMonday}`)).toBeVisible();
    await expect(page.getByTestId(`timeline-day-${weekSunday}`)).toBeVisible();

    // 2. Verify Monday contents: daily context, estimated activity with start->end fatigue, linked check-ins, untimed retro check-in showing '—'
    const mondayCard = page.getByTestId(`timeline-day-${weekMonday}`);
    await expect(mondayCard.getByTestId(`timeline-context-pill-${mondayContext.id}`)).toContainText(
      'Illness',
    );
    await expect(mondayCard.getByTestId(`timeline-context-pill-${mondayContext.id}`)).toContainText(
      'Sore throat',
    );

    const actItem = mondayCard.getByTestId(`timeline-activity-item-${mondayActRes.activity.id}`);
    await expect(actItem).toContainText('Grocery shopping');
    await expect(
      mondayCard.getByTestId(`timeline-activity-time-${mondayActRes.activity.id}`),
    ).toHaveText('~10:00–10:45');
    await expect(
      mondayCard.getByTestId(`timeline-activity-estimated-${mondayActRes.activity.id}`),
    ).toHaveText('est.');
    await expect(
      mondayCard.getByTestId(`timeline-activity-fatigue-${mondayActRes.activity.id}`),
    ).toContainText('4 → 7');
    await expect(
      mondayCard.getByTestId(`timeline-fatigue-link-${mondayActRes.activity.id}-end`),
    ).toContainText('End · Grocery shopping');

    // Untimed retroactive check-in displays '—' rather than a wrong-day clock time
    await expect(mondayCard.getByTestId(`timeline-fatigue-time-${untimedRetro.id}`)).toHaveText(
      '—',
    );

    // 3. Verify Tuesday (unlogged day) renders neutrally without false zero fatigue
    const tuesdayCard = page.getByTestId(`timeline-day-${weekTuesday}`);
    await expect(tuesdayCard.getByTestId(`timeline-day-empty-${weekTuesday}`)).toHaveText(
      'No entries logged',
    );

    // 4. Verify Wednesday: active upcoming event appears; converted event does NOT appear as an event row (only its activity log appears); cancelled event & in-progress activity excluded
    const wedCard = page.getByTestId(`timeline-day-${weekWednesday}`);
    await expect(wedCard.getByTestId(`timeline-event-item-${activeEvent.id}`)).toContainText(
      'Physio session',
    );
    await expect(wedCard.getByTestId(`timeline-event-item-${convertedEvent.id}`)).toHaveCount(0);
    await expect(wedCard).not.toContainText('Cancelled coffee');
    await expect(page.locator('main')).not.toContainText('Active in-progress reading');

    // 5. Inline add, edit, and delete Daily Context directly on /timeline (Tuesday)
    await tuesdayCard.getByTestId(`timeline-add-context-btn-${weekTuesday}`).click();
    await tuesdayCard.getByLabel('New timeline context label').fill('High stress');
    await tuesdayCard.getByLabel('New timeline context notes').fill('Busy morning');
    await tuesdayCard.getByRole('button', { name: 'Save' }).click();
    await expect(tuesdayCard).toContainText('High stress');

    await tuesdayCard.getByRole('button', { name: 'Edit High stress' }).click();
    await tuesdayCard.getByLabel('Edit context label').fill('Moderate stress');
    await tuesdayCard.getByRole('button', { name: 'Save' }).click();
    await expect(tuesdayCard).toContainText('Moderate stress');

    await page.reload();
    await expect(page.getByTestId(`timeline-day-${weekTuesday}`)).toContainText('Moderate stress');

    await page
      .getByTestId(`timeline-day-${weekTuesday}`)
      .getByRole('button', { name: 'Delete Moderate stress' })
      .click();
    await expect(page.getByTestId(`timeline-day-${weekTuesday}`)).not.toContainText(
      'Moderate stress',
    );

    // 6. Switch to Day mode and navigate cleanly using date picker & Prev/Next
    await page.getByTestId('timeline-date-picker').fill(weekMonday);
    await page.getByTestId('timeline-mode-day').click();
    await expect(page.getByTestId('timeline-mode-day')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`timeline-day-${weekMonday}`)).toBeVisible();
    await expect(page.getByTestId(`timeline-day-${weekTuesday}`)).toHaveCount(0);

    await page.getByTestId('timeline-next').click();
    await expect(page.getByTestId(`timeline-day-${weekTuesday}`)).toBeVisible();
    await expect(page.getByTestId(`timeline-day-${weekMonday}`)).toHaveCount(0);

    await page.getByTestId('timeline-prev').click();
    await expect(page.getByTestId(`timeline-day-${weekMonday}`)).toBeVisible();
  });

  test('renders Phase 3.1 single-day graphical Chart view with zone bands, fatigue curve, stacked swimlane activities, tooltips, untimed strip, empty-day state, and dark theme', async ({
    page,
    request,
  }) => {
    const todayNz = getTodayNz();
    const weekMonday = getStartOfWeekIso(todayNz);
    const weekTuesday = addDaysIso(weekMonday, 1);

    // Seed Daily Context on Monday
    const mondayContext = (await (
      await request.post('/api/v1/daily-context', {
        data: { entryDate: weekMonday, label: 'Illness', notes: 'Head cold' },
      })
    ).json()) as { id: string };

    // Two back-to-back short activities (07:00–07:30, 07:30–08:00) -> both must show readable labels on staggered rows
    const walkAct = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Morning walk',
          kind: 'draining',
          activityDate: weekMonday,
          startedAt: nzDateTimeToIso(weekMonday, '07:00'),
          endedAt: nzDateTimeToIso(weekMonday, '07:30'),
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 3 },
        },
      })
    ).json()) as { activity: { id: string } };

    const breakfastAct = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Breakfast',
          kind: 'neutral',
          activityDate: weekMonday,
          startedAt: nzDateTimeToIso(weekMonday, '07:30'),
          endedAt: nzDateTimeToIso(weekMonday, '08:00'),
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 3 },
        },
      })
    ).json()) as { activity: { id: string } };

    // Timed Draining activity (10:00–11:00, estimated) with start (4) & end (7) fatigue check-ins
    const groceryAct = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Grocery run',
          kind: 'draining',
          category: 'Errands',
          activityDate: weekMonday,
          startedAt: nzDateTimeToIso(weekMonday, '10:00'),
          endedAt: nzDateTimeToIso(weekMonday, '11:00'),
          timesAreEstimated: true,
          startFatigueCheckIn: { mode: 'new', fatigueLevel: 4, notes: 'Before shopping' },
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 7, notes: 'Tired afterwards' },
          notes: 'Crowded aisles',
        },
      })
    ).json()) as {
      activity: { id: string; startFatigueEntryId: string; endFatigueEntryId: string };
    };

    // Overlapping Restorative activity (10:30–11:15, exact) -> must stack onto a distinct swimlane row
    const breathingAct = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Guided breathing',
          kind: 'restorative',
          category: 'Rest',
          activityDate: weekMonday,
          startedAt: nzDateTimeToIso(weekMonday, '10:30'),
          endedAt: nzDateTimeToIso(weekMonday, '11:15'),
          timesAreEstimated: false,
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 5 },
          notes: 'Calmed down',
        },
      })
    ).json()) as { activity: { id: string; endFatigueEntryId: string } };

    // Start-only Neutral activity (14:00, endedAt null) -> renders as a pin marker
    const phonePinAct = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Quick phone call',
          kind: 'neutral',
          activityDate: weekMonday,
          startedAt: nzDateTimeToIso(weekMonday, '14:00'),
          endedAt: null,
          endFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        },
      })
    ).json()) as { activity: { id: string; endFatigueEntryId: string } };

    // Untimed retroactive fatigue check-in + untimed completed activity -> kept off clock X-axis
    const untimedFatigue = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          entryDate: weekMonday,
          occurredAt: null,
          fatigueLevel: 3,
          notes: 'Untimed morning reflection',
        },
      })
    ).json()) as { id: string };

    const untimedAct = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Fold laundry',
          kind: 'neutral',
          activityDate: weekMonday,
          startedAt: null,
          endedAt: null,
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: untimedFatigue.id },
          notes: 'Afternoon chore',
        },
      })
    ).json()) as { activity: { id: string } };

    // Active upcoming event & in-progress activity -> excluded from Chart view
    await request.post('/api/v1/events', {
      data: {
        title: 'Upcoming doctor visit',
        eventDate: weekMonday,
        startTime: '16:00',
        kind: 'draining',
      },
    });
    await request.post('/api/v1/activity-logs/start', {
      data: {
        activityName: 'Active in-progress task',
        kind: 'neutral',
        startedAt: nzDateTimeToIso(weekMonday, '08:00'),
      },
    });

    // 1. Open /timeline -> defaults to List mode with persistent List | Chart toggle
    await page.goto('/timeline');
    await expect(page.getByTestId('timeline-view-list')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('timeline-view-chart')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('timeline-mode-week')).toBeVisible();

    // 2. Jump to Monday and switch to Chart mode -> Day | 7-Day Week selector hides while container keeps consistent wide width
    await page.getByTestId('timeline-date-picker').fill(weekMonday);
    const listContainerBox = await page.getByTestId('layout-content-container').boundingBox();
    expect(listContainerBox).not.toBeNull();
    expect(listContainerBox!.width).toBeGreaterThanOrEqual(1500);
    await page.getByTestId('timeline-view-chart').click();

    await expect(page.getByTestId('timeline-view-chart')).toHaveAttribute('aria-pressed', 'true');
    const chartContainerBox = await page.getByTestId('layout-content-container').boundingBox();
    expect(chartContainerBox).not.toBeNull();
    expect(Math.abs(chartContainerBox!.width - listContainerBox!.width)).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('timeline-mode-day')).toHaveCount(0);
    await expect(page.getByTestId('timeline-mode-week')).toHaveCount(0);
    await expect(page.getByTestId('timeline-day-chart')).toBeVisible();

    // 3. Default 05:00–22:00 X-axis with hourly ticks, Full 24h toggle, 1–10 Y-axis, horizontal track headers, and zone bands
    await expect(page.getByTestId('timeline-chart-fatigue-header')).toHaveText('Fatigue (1–10)');
    await expect(page.getByTestId('timeline-chart-activities-header')).toHaveText('Activities');
    await expect(page.getByTestId('timeline-chart-range-daytime')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('timeline-chart-x-tick-5')).toHaveText('05:00');
    await expect(page.getByTestId('timeline-chart-x-tick-12')).toHaveText('12:00');
    await expect(page.getByTestId('timeline-chart-x-tick-22')).toHaveText('22:00');
    await expect(page.getByTestId('timeline-chart-x-tick-0')).toHaveCount(0);
    await expect(page.getByTestId('timeline-chart-y-tick-1')).toHaveText('1');
    await expect(page.getByTestId('timeline-chart-y-tick-10')).toHaveText('10');
    await expect(page.getByTestId('timeline-chart-zone-low')).toBeVisible();
    await expect(page.getByTestId('timeline-chart-zone-mid')).toBeVisible();
    await expect(page.getByTestId('timeline-chart-zone-high')).toBeVisible();

    // Switch to Full 24h and verify 00:00–24:00 ticks, then switch back to 05:00–22:00
    await page.getByTestId('timeline-chart-range-full24h').click();
    await expect(page.getByTestId('timeline-chart-x-tick-0')).toHaveText('00:00');
    await expect(page.getByTestId('timeline-chart-x-tick-24')).toHaveText('24:00');
    await page.getByTestId('timeline-chart-range-daytime').click();
    await expect(page.getByTestId('timeline-chart-x-tick-5')).toHaveText('05:00');
    await expect(page.getByTestId('timeline-chart-x-tick-22')).toHaveText('22:00');

    // 4. Day-level Daily Context badge at top of chart
    await expect(
      page.getByTestId(`timeline-chart-context-badge-${mondayContext.id}`),
    ).toContainText('Illness');
    await expect(
      page.getByTestId(`timeline-chart-context-badge-${mondayContext.id}`),
    ).toContainText('Head cold');

    // 5. Fatigue curve & timed check-in points + hover crosshair & tooltip (no score labels above dots)
    await expect(page.getByTestId('timeline-chart-fatigue-line')).toBeVisible();
    const endPoint = page.getByTestId(
      `timeline-chart-fatigue-point-${groceryAct.activity.endFatigueEntryId}`,
    );
    await expect(endPoint).toBeVisible();
    await expect(endPoint.locator('text')).toHaveCount(0);
    await endPoint.hover();
    await expect(page.getByTestId('timeline-chart-crosshair')).toBeAttached();
    const fatigueTooltip = page.getByTestId('timeline-chart-tooltip');
    await expect(fatigueTooltip).toBeVisible();
    await expect(fatigueTooltip).toContainText('Fatigue 7');
    await expect(fatigueTooltip).toContainText('11:00');
    await expect(fatigueTooltip).toContainText('End · Grocery run');
    await expect(fatigueTooltip).toContainText('Tired afterwards');

    // 6. Swimlane activity bars (short back-to-back label staggering + dashed estimated + overlap stacking + vertical band + pin label) & tooltip
    const walkBar = page.getByTestId(`timeline-chart-activity-bar-${walkAct.activity.id}`);
    const breakfastBar = page.getByTestId(
      `timeline-chart-activity-bar-${breakfastAct.activity.id}`,
    );
    await expect(
      page.getByTestId(`timeline-chart-activity-label-${walkAct.activity.id}`),
    ).toHaveText('Morning walk');
    await expect(
      page.getByTestId(`timeline-chart-activity-label-${breakfastAct.activity.id}`),
    ).toHaveText('Breakfast');
    const walkRow = await walkBar.getAttribute('data-row');
    const breakfastRow = await breakfastBar.getAttribute('data-row');
    expect(walkRow).not.toBe(breakfastRow);

    const groceryBar = page.getByTestId(`timeline-chart-activity-bar-${groceryAct.activity.id}`);
    const breathingBar = page.getByTestId(
      `timeline-chart-activity-bar-${breathingAct.activity.id}`,
    );
    const phonePin = page.getByTestId(`timeline-chart-activity-pin-${phonePinAct.activity.id}`);

    await expect(groceryBar).toHaveAttribute('data-kind', 'draining');
    await expect(groceryBar).toHaveAttribute('data-estimated', 'true');
    await expect(
      page.getByTestId(`timeline-chart-activity-rect-${groceryAct.activity.id}`),
    ).toHaveAttribute('stroke-dasharray', '4 3');
    await expect(
      page.getByTestId(`timeline-chart-activity-label-${groceryAct.activity.id}`),
    ).toHaveText('Grocery run (est.)');
    await expect(
      page.getByTestId(`timeline-chart-activity-band-${groceryAct.activity.id}`),
    ).toBeVisible();

    await expect(breathingBar).toHaveAttribute('data-kind', 'restorative');
    await expect(breathingBar).toHaveAttribute('data-estimated', 'false');
    await expect(phonePin).toHaveAttribute('data-kind', 'neutral');
    await expect(
      page.getByTestId(`timeline-chart-activity-label-${phonePinAct.activity.id}`),
    ).toHaveText('Quick phone call');

    // Overlapping activities must sit on different swimlane rows with distinct vertical positions
    const groceryRow = await groceryBar.getAttribute('data-row');
    const breathingRow = await breathingBar.getAttribute('data-row');
    expect(groceryRow).not.toBe(breathingRow);
    const groceryBox = await groceryBar.boundingBox();
    const breathingBox = await breathingBar.boundingBox();
    expect(groceryBox).not.toBeNull();
    expect(breathingBox).not.toBeNull();
    expect(Math.abs((groceryBox?.y ?? 0) - (breathingBox?.y ?? 0))).toBeGreaterThan(15);

    // Hover estimated activity bar -> rich tooltip
    await groceryBar.hover();
    const activityTooltip = page.getByTestId('timeline-chart-tooltip');
    await expect(activityTooltip).toBeVisible();
    await expect(activityTooltip).toContainText('Grocery run');
    await expect(activityTooltip).toContainText('− Draining');
    await expect(activityTooltip).toContainText('~10:00–11:00');
    await expect(activityTooltip).toContainText('est.');
    await expect(activityTooltip).toContainText('60m');
    await expect(activityTooltip).toContainText('Fatigue 4 → 7 (+3)');
    await expect(activityTooltip).toContainText('Errands');
    await expect(activityTooltip).toContainText('Crowded aisles');

    // 7. Untimed entries stay off clock axis and appear in the Untimed entries strip
    await expect(page.getByTestId(`timeline-chart-fatigue-point-${untimedFatigue.id}`)).toHaveCount(
      0,
    );
    await expect(
      page.getByTestId(`timeline-chart-activity-bar-${untimedAct.activity.id}`),
    ).toHaveCount(0);
    const untimedStrip = page.getByTestId('timeline-chart-untimed-strip');
    await expect(untimedStrip).toBeVisible();
    await expect(untimedStrip).toContainText('Untimed entries (2)');
    await expect(
      untimedStrip.getByTestId(`timeline-chart-untimed-fatigue-${untimedFatigue.id}`),
    ).toContainText('Fatigue 3');
    await expect(
      untimedStrip.getByTestId(`timeline-chart-untimed-activity-${untimedAct.activity.id}`),
    ).toContainText('Fold laundry');

    // Upcoming events and in-progress activities remain excluded from Chart view
    await expect(page.locator('main')).not.toContainText('Upcoming doctor visit');
    await expect(page.locator('main')).not.toContainText('Active in-progress task');

    // 8. Single-day Next navigation steps to Tuesday (empty unlogged day -> neutral state, no 0 line)
    await page.getByTestId('timeline-next').click();
    await expect(page.getByTestId('timeline-date-picker')).toHaveValue(weekTuesday);
    await expect(page.getByTestId('timeline-chart-empty')).toBeVisible();
    await expect(page.getByTestId('timeline-chart-fatigue-line')).toHaveCount(0);
    await expect(page.getByTestId('timeline-chart-untimed-strip')).toHaveCount(0);
    await expect(page.getByTestId('timeline-chart-x-tick-5')).toHaveText('05:00');
    await expect(page.getByTestId('timeline-chart-x-tick-22')).toHaveText('22:00');

    // 9. Dark mode renders cleanly on Chart view under strict runtime hygiene
    await page.getByRole('button', { name: 'Dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 10. Step Prev back to Monday and switch back to List via Untimed strip button -> restores 7-Day Week selector with consistent wide width
    await page.getByTestId('timeline-prev').click();
    await expect(page.getByTestId('timeline-date-picker')).toHaveValue(weekMonday);
    await page.getByTestId('timeline-chart-switch-to-list').click();

    await expect(page.getByTestId('timeline-view-list')).toHaveAttribute('aria-pressed', 'true');
    const restoredListBox = await page.getByTestId('layout-content-container').boundingBox();
    expect(restoredListBox).not.toBeNull();
    expect(restoredListBox!.width).toBeGreaterThanOrEqual(1500);
    await expect(page.getByTestId('timeline-mode-week')).toBeVisible();
    await expect(page.getByTestId('timeline-mode-week')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId(`timeline-day-${weekMonday}`)).toBeVisible();
  });
});
