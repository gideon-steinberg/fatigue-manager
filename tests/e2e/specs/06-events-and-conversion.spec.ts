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

test.describe('Phase 2 — Strictly Single-Day Upcoming Events & Post-Event Conversion (FR-4, FR-7)', () => {
  test('creates single-day events, shows Coming Up on /today without leaking onto /, and does not prematurely prompt for today events', async ({
    page,
  }) => {
    const todayNz = getTodayNz();
    const inTwoDaysNz = addDaysIso(todayNz, 2);

    // 1. Navigate to /library -> Upcoming Events tab
    await page.goto('/library');
    await page.getByTestId('library-tab-events').click();
    await expect(page.getByTestId('upcoming-events-tab')).toBeVisible();

    // Verify strictly single-day form (no end date, no 1-5 expected impact)
    const form = page.getByTestId('upcoming-event-form');
    await expect(form.getByLabel(/end date/i)).toHaveCount(0);
    await expect(form.getByLabel(/expected impact/i)).toHaveCount(0);

    // 2. Create an event scheduled for TODAY (neutral)
    await form.getByLabel('Event title').fill('Afternoon coffee');
    await form.getByLabel('Event expected outcome').selectOption('neutral');
    await form.getByLabel('Event date').fill(todayNz);
    await form.getByLabel('Event start time').fill('15:00');
    await form.getByLabel('Event notes').fill('Quiet cafe');
    await form.getByTestId('create-upcoming-event-btn').click();
    await expect(page.getByText('Afternoon coffee')).toBeVisible();

    // 3. Create a future event in 2 days (draining)
    await form.getByLabel('Event title').fill('Family lunch');
    await form.getByLabel('Event expected outcome').selectOption('draining');
    await form.getByLabel('Event date').fill(inTwoDaysNz);
    await form.getByLabel('Event start time').fill('12:30');
    await form.getByTestId('create-upcoming-event-btn').click();
    await expect(page.getByText('Family lunch')).toBeVisible();

    // 4. Verify / (Log) remains strictly logging-only with NO events or conversion banners (FR-7)
    await page.goto('/');
    await expect(page.getByTestId('quick-fatigue-card')).toBeVisible();
    await expect(page.getByTestId('today-coming-up')).toHaveCount(0);
    await expect(page.getByTestId('today-pending-conversion-banner')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Family lunch');
    await expect(page.locator('main')).not.toContainText('Afternoon coffee');

    // 5. Navigate to /today -> both events appear in Coming Up, and NO conversion banner appears for today's event
    await page.getByRole('link', { name: 'Today', exact: true }).click();
    await expect(page.getByTestId('today-pending-conversion-banner')).toHaveCount(0);

    const comingUp = page.getByTestId('today-coming-up');
    await expect(comingUp).toBeVisible();
    await expect(comingUp).toContainText('Afternoon coffee');
    await expect(comingUp).toContainText('15:00');
    await expect(comingUp).toContainText('Today');
    await expect(comingUp).toContainText('Log now');
    await expect(comingUp).toContainText('Family lunch');
    await expect(comingUp).toContainText('12:30');

    // 6. Reload and confirm persistence
    await page.reload();
    await expect(page.getByTestId('today-pending-conversion-banner')).toHaveCount(0);
    await expect(page.getByTestId('today-coming-up')).toContainText('Family lunch');
    await expect(page.getByTestId('today-coming-up')).toContainText('Afternoon coffee');

    // 7. Clicking "+ Add Event" navigates straight to /library?tab=events
    await page.getByTestId('today-add-event-link').click();
    await expect(page).toHaveURL(/\/library\?tab=events$/);
    await expect(page.getByTestId('upcoming-events-tab')).toBeVisible();
  });

  test('prompts strictly past events for conversion, atomically logs activity with carried startTime + check-ins + estimated times, rejects duplicate conversion (409), and supports dismiss/cancel/edit/delete', async ({
    page,
    request,
    runtimeHygiene,
  }) => {
    const todayNz = getTodayNz();
    const yesterdayNz = addDaysIso(todayNz, -1);
    const twoDaysAgoNz = addDaysIso(todayNz, -2);
    const tomorrowNz = addDaysIso(todayNz, 1);

    // Seed a reusable template and 3 strictly past events + 1 future event
    const tmpl = (await (
      await request.post('/api/v1/activity-templates', {
        data: {
          name: 'Physio appointment',
          kind: 'restorative',
          category: 'Health',
          defaultDurationMinutes: 45,
        },
      })
    ).json()) as { id: string };

    const pastTimed = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Physio appointment',
          eventDate: yesterdayNz,
          startTime: '10:00',
          activityTemplateId: tmpl.id,
          notes: 'Upper back work',
        },
      })
    ).json()) as { id: string };

    const pastDismiss = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Brief parcel pickup',
          eventDate: twoDaysAgoNz,
          kind: 'neutral',
        },
      })
    ).json()) as { id: string };

    const pastCancel = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Cancelled dinner',
          eventDate: twoDaysAgoNz,
          kind: 'draining',
        },
      })
    ).json()) as { id: string };

    const futureEditable = (await (
      await request.post('/api/v1/events', {
        data: {
          title: 'Doctor follow-up',
          eventDate: tomorrowNz,
          startTime: '11:00',
          kind: 'draining',
        },
      })
    ).json()) as { id: string };

    // 1. Verify / (Log) still shows NO conversion banner (FR-7)
    await page.goto('/');
    await expect(page.getByTestId('today-pending-conversion-banner')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Physio appointment');

    // 2. Visit /today -> gentle conversion banner shows all 3 past events
    await page.goto('/today');
    const banner = page.getByTestId('today-pending-conversion-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Physio appointment');
    await expect(banner).toContainText('Brief parcel pickup');
    await expect(banner).toContainText('Cancelled dinner');

    // 3. Convert pastTimed via ConvertEventModal:
    // verify carried startTime (10:00), no manual duration input, auto duration preview, estimated times, start + end check-ins
    await page.getByTestId(`today-convert-event-${pastTimed.id}`).click();
    const modal = page.getByTestId('convert-event-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel('Converted start time')).toHaveValue('10:00');
    await expect(modal.getByLabel('Converted category')).toHaveValue('Health');
    await expect(modal.getByLabel(/duration \(min\)/i)).toHaveCount(0);

    // Use template typical duration (45m -> 10:45) and toggle Times are an estimate
    await modal.getByTestId('convert-use-typical-duration').click();
    await expect(modal.getByLabel('Converted end time')).toHaveValue('10:45');
    await expect(modal.getByTestId('convert-auto-duration')).toContainText(
      'Auto-calculated duration: 45 min',
    );
    await modal.getByTestId('convert-times-estimated').check();

    // Add optional starting check-in (5) and mandatory ending check-in (3)
    await modal.getByTestId('convert-start-checkin-toggle').click();
    await modal.getByTestId('convert-start-checkin-level-5').click();
    await modal.getByTestId('convert-end-checkin-level-3').click();

    await modal.getByTestId('confirm-convert-event').click();
    await expect(modal).toHaveCount(0);

    // Converted event disappears from banner
    await expect(page.getByTestId(`today-pending-event-${pastTimed.id}`)).toHaveCount(0);

    // Verify converted activity persisted in PostgreSQL via API with auto duration, estimated flag, and linked check-ins
    const logsRes = await request.get(
      `/api/v1/activity-logs?from=${yesterdayNz}&to=${yesterdayNz}`,
    );
    expect(logsRes.status()).toBe(200);
    const logsJson = (await logsRes.json()) as {
      items: Array<{
        activityName: string;
        sourceEventId: string | null;
        durationMinutes: number | null;
        timesAreEstimated: boolean;
        startFatigueEntry: { fatigueLevel: number } | null;
        endFatigueEntry: { fatigueLevel: number } | null;
      }>;
    };
    const convertedLog = logsJson.items.find((l) => l.sourceEventId === pastTimed.id);
    expect(convertedLog).toBeDefined();
    expect(convertedLog?.activityName).toBe('Physio appointment');
    expect(convertedLog?.durationMinutes).toBe(45);
    expect(convertedLog?.timesAreEstimated).toBe(true);
    expect(convertedLog?.startFatigueEntry?.fatigueLevel).toBe(5);
    expect(convertedLog?.endFatigueEntry?.fatigueLevel).toBe(3);

    // 4. Duplicate conversion rejected with 409 Conflict
    runtimeHygiene.allowStatus(409);
    const dupConvert = await request.post(`/api/v1/events/${pastTimed.id}/convert`, {
      data: { endFatigueCheckIn: { mode: 'new', fatigueLevel: 4 } },
    });
    expect(dupConvert.status()).toBe(409);

    // 5. Dismiss ("Happened, don't log") and Cancel the remaining two past events
    await page.getByTestId(`today-dismiss-event-${pastDismiss.id}`).click();
    await expect(page.getByTestId(`today-pending-event-${pastDismiss.id}`)).toHaveCount(0);

    await page.getByTestId(`today-cancel-event-${pastCancel.id}`).click();
    await expect(page.getByTestId('today-pending-conversion-banner')).toHaveCount(0);

    // Reload /today and confirm banner stays dismissed
    await page.reload();
    await expect(page.getByTestId('today-pending-conversion-banner')).toHaveCount(0);

    // 6. Verify statuses on /library?tab=events and edit/delete futureEditable
    await page.goto('/library?tab=events');
    await expect(page.getByTestId('events-pending-conversion-banner')).toHaveCount(0);

    await page.getByTestId('events-filter-converted').click();
    await expect(page.getByTestId(`upcoming-event-row-${pastTimed.id}`)).toContainText(
      'Physio appointment',
    );
    await expect(page.getByTestId(`event-status-badge-${pastTimed.id}`)).toContainText('Converted');

    await page.getByTestId('events-filter-completed_without_log').click();
    await expect(page.getByTestId(`upcoming-event-row-${pastDismiss.id}`)).toContainText(
      'Brief parcel pickup',
    );

    await page.getByTestId('events-filter-cancelled').click();
    await expect(page.getByTestId(`upcoming-event-row-${pastCancel.id}`)).toContainText(
      'Cancelled dinner',
    );

    // Edit and then delete the future upcoming event
    await page.getByTestId('events-filter-upcoming').click();
    const row = page.getByTestId(`upcoming-event-row-${futureEditable.id}`);
    await expect(row).toContainText('Doctor follow-up');
    await row.getByRole('button', { name: 'Edit Doctor follow-up' }).click();
    await row.getByLabel('Edit event title').fill('GP follow-up');
    await row.getByTestId(`save-edit-event-${futureEditable.id}`).click();
    await expect(row).toContainText('GP follow-up');

    await page.reload();
    await expect(page.getByTestId(`upcoming-event-row-${futureEditable.id}`)).toContainText(
      'GP follow-up',
    );

    await page
      .getByTestId(`upcoming-event-row-${futureEditable.id}`)
      .getByRole('button', { name: 'Delete GP follow-up' })
      .click();
    await expect(page.getByTestId(`upcoming-event-row-${futureEditable.id}`)).toHaveCount(0);
  });
});
