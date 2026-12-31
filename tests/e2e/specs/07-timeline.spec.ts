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

test.describe('Phase 3 — Unified Timeline (FR-5.1, FR-8)', () => {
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
});
