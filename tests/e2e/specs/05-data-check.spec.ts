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

/** Converts YYYY-MM-DD + HH:mm in Pacific/Auckland into a UTC ISO string. */
function nzToIso(dateStr: string, timeStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hour, minute] = timeStr.split(':').map(Number);
  const targetWallMs = Date.UTC(year!, month! - 1, day!, hour!, minute!, 0, 0);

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

  const offsetAt = (ms: number): number => {
    const parts = fmt.formatToParts(new Date(ms));
    const lookup = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((p) => p.type === type)!.value);
    const nzWallMs = Date.UTC(
      lookup('year'),
      lookup('month') - 1,
      lookup('day'),
      lookup('hour'),
      lookup('minute'),
      lookup('second'),
      0,
    );
    return nzWallMs - ms;
  };

  const firstPass = targetWallMs - offsetAt(targetWallMs);
  return new Date(targetWallMs - offsetAt(firstPass)).toISOString();
}

test.describe('Phase 1.6 — Chronological Data Checker (/data-check, FR-3, FR-7, FR-9)', () => {
  test('keeps / free of warnings, surfaces chronological anomalies with estimated-time context, and resolves them inline', async ({
    page,
    request,
  }) => {
    const todayNz = getTodayNz();
    const twoDaysAgo = addDaysIso(todayNz, -2);
    const threeDaysAgo = addDaysIso(todayNz, -3);

    // 1. Seed retroactive check-ins & activities with chronological anomalies:
    // - Activity 1 ("Retro walk", estimated times 10:00–11:00 on twoDaysAgo):
    //   links 18:00 check-in as START and 09:30 check-in as END (start after end + time conflict!)
    // - Activity 2 ("Overlapping errands", 10:30–11:30 on twoDaysAgo):
    //   overlaps Activity 1 AND links a check-in dated threeDaysAgo (date mismatch!)
    const lateCheckIn = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          fatigueLevel: 7,
          entryDate: twoDaysAgo,
          occurredAt: nzToIso(twoDaysAgo, '18:00'),
          notes: 'Late fatigue',
        },
      })
    ).json()) as { id: string };

    const earlyCheckIn = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          fatigueLevel: 4,
          entryDate: twoDaysAgo,
          occurredAt: nzToIso(twoDaysAgo, '09:30'),
          notes: 'Early fatigue',
        },
      })
    ).json()) as { id: string };

    const wrongDayCheckIn = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          fatigueLevel: 6,
          entryDate: threeDaysAgo,
          occurredAt: nzToIso(threeDaysAgo, '09:00'),
          notes: 'Wrong day check-in',
        },
      })
    ).json()) as { id: string };

    const act1 = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Retro walk',
          kind: 'draining',
          activityDate: twoDaysAgo,
          startedAt: nzToIso(twoDaysAgo, '10:00'),
          endedAt: nzToIso(twoDaysAgo, '11:00'),
          timesAreEstimated: true,
          startFatigueCheckIn: { mode: 'existing', fatigueEntryId: lateCheckIn.id },
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: earlyCheckIn.id },
        },
      })
    ).json()) as { activity: { id: string } };

    const act2 = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Overlapping errands',
          kind: 'draining',
          activityDate: twoDaysAgo,
          startedAt: nzToIso(twoDaysAgo, '10:30'),
          endedAt: nzToIso(twoDaysAgo, '11:30'),
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: wrongDayCheckIn.id },
        },
      })
    ).json()) as { activity: { id: string } };

    // 2. Verify / (Log) remains strictly distraction-free with NO chronological warning banners (FR-7)
    await page.goto('/');
    await expect(page.getByTestId('quick-fatigue-card')).toBeVisible();
    await expect(page.getByTestId('quick-activity-card')).toBeVisible();
    await expect(page.getByTestId('data-check-issues-list')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Order issue');

    // 3. Navigate to Data Check via sidebar -> verify all expected anomalies and Est. badge appear
    await page.getByRole('link', { name: 'Data Check', exact: true }).click();
    await expect(page).toHaveURL(/\/data-check$/);
    const list = page.getByTestId('data-check-issues-list');
    await expect(list).toBeVisible();

    await expect(list.locator('[data-issue-code="start_checkin_after_end_checkin"]')).toBeVisible();
    await expect(list.locator('[data-issue-code="overlapping_activities"]')).toBeVisible();
    await expect(list.locator('[data-issue-code="checkin_date_mismatch"]')).toBeVisible();
    await expect(list.getByTestId('data-check-estimated-badge').first()).toContainText(
      'Est. times',
    );

    // 4. Fix Issue A (wrongDayCheckIn date mismatch): click Edit check-in directly on /data-check
    const dateMismatchCard = list.locator('[data-issue-code="checkin_date_mismatch"]');
    await dateMismatchCard.getByTestId(`data-check-edit-fatigue-${wrongDayCheckIn.id}`).click();
    await expect(page.getByTestId('edit-fatigue-modal')).toBeVisible();
    await page.getByLabel('Edit fatigue date').fill(twoDaysAgo);
    await page.getByLabel('Edit fatigue time', { exact: true }).fill('19:30');
    await page.getByTestId('save-edit-fatigue').click();
    await expect(list.locator('[data-issue-code="checkin_date_mismatch"]')).toHaveCount(0);

    // 5. Fix Issue B (overlapping activities): shift "Overlapping errands" to 18:30–19:30 inline via EditActivityModal
    const overlapCard = list.locator('[data-issue-code="overlapping_activities"]');
    await overlapCard.getByTestId(`data-check-edit-activity-${act2.activity.id}`).click();
    await expect(page.getByTestId('edit-activity-modal')).toBeVisible();
    await page.getByLabel('Edit activity start time').fill('18:30');
    await page.getByLabel('Edit activity end time').fill('19:30');
    await expect(page.getByTestId('edit-activity-auto-duration')).toContainText(
      'Auto-calculated duration: 60 min',
    );
    await page.getByTestId('save-edit-activity').click();
    await expect(list.locator('[data-issue-code="overlapping_activities"]')).toHaveCount(0);

    // 6. Fix Issue C (start check-in after end check-in & time conflict on "Retro walk"):
    // Open EditActivityModal on Retro walk directly from the order issue card, extend end time to 18:00
    // and swap start/end check-ins so 09:30 (earlyCheckIn) is start and 18:00 (lateCheckIn) is end
    const orderCard = list.locator('[data-issue-code="start_checkin_after_end_checkin"]');
    await orderCard.getByTestId(`data-check-edit-activity-${act1.activity.id}`).click();
    const editModal = page.getByTestId('edit-activity-modal');
    await expect(editModal).toBeVisible();
    await editModal.getByLabel('Edit activity end time').fill('18:00');
    await editModal.getByTestId('edit-activity-start-checkin-mode-none').click();
    await editModal.getByTestId(`edit-activity-end-checkin-existing-${lateCheckIn.id}`).click();
    await editModal.getByTestId('edit-activity-start-checkin-mode-existing').click();
    await editModal.getByTestId(`edit-activity-start-checkin-existing-${earlyCheckIn.id}`).click();
    await page.getByTestId('save-edit-activity').click();

    // 7. All issues should clear immediately into the calm all-clear state and persist across full reload
    await expect(page.getByTestId('data-check-all-clear')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('data-check-all-clear')).toBeVisible();
  });

  test('stamps inline starting check-in with activity startedAt (Scenario A) and allows repairing check-in occurredAt from /data-check', async ({
    page,
    request,
  }) => {
    const todayNz = getTodayNz();

    // Seed an earlier-today activity (09:00-10:00) with ending check-in at 10:00 and NO start check-in
    const endCheckIn = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          fatigueLevel: 6,
          entryDate: todayNz,
          occurredAt: nzToIso(todayNz, '10:00'),
        },
      })
    ).json()) as { id: string };

    const seededActivity = (await (
      await request.post('/api/v1/activity-logs', {
        data: {
          activityName: 'Morning Walk',
          kind: 'draining',
          activityDate: todayNz,
          startedAt: nzToIso(todayNz, '09:00'),
          endedAt: nzToIso(todayNz, '10:00'),
          endFatigueCheckIn: { mode: 'existing', fatigueEntryId: endCheckIn.id },
        },
      })
    ).json()) as { activity: { id: string } };

    // Open /today, edit Morning Walk to add a NEW starting fatigue check-in (3)
    await page.goto('/today');
    await page
      .getByTestId(`today-activity-item-${seededActivity.activity.id}`)
      .getByRole('button', { name: 'Edit Morning Walk' })
      .click();
    await expect(page.getByTestId('edit-activity-modal')).toBeVisible();
    await page.getByTestId('edit-activity-start-checkin-toggle').click();
    await page.getByTestId('edit-activity-start-checkin-level-3').click();
    await page.getByTestId('save-edit-activity').click();
    await expect(page.getByTestId('edit-activity-modal')).toHaveCount(0);

    // Feed must order: 09:00 Start -> 09:00-10:00 Morning Walk -> 10:00 End
    const feedItems = page.locator('[data-testid="today-log-feed"] ul > li');
    await expect(feedItems).toHaveCount(3);
    await expect(feedItems.nth(0)).toContainText('09:00');
    await expect(feedItems.nth(0)).toContainText('Fatigue 3');
    await expect(feedItems.nth(0)).toContainText('Start · Morning Walk');
    await expect(feedItems.nth(1)).toContainText('09:00–10:00');
    await expect(feedItems.nth(1)).toContainText('Morning Walk');
    await expect(feedItems.nth(2)).toContainText('10:00');
    await expect(feedItems.nth(2)).toContainText('Fatigue 6');
    await expect(feedItems.nth(2)).toContainText('End · Morning Walk');

    // Navigate to /data-check -> must be All clear (0 issues)
    await page.getByRole('link', { name: 'Data Check', exact: true }).click();
    await expect(page.getByTestId('data-check-all-clear')).toBeVisible();

    // Now create an activity (14:00-15:00) whose ending check-in occurred at 13:00 (before start)
    // and repair the check-in's occurredAt directly from /data-check using EditFatigueModal's time field
    const tooEarlyEnd = (await (
      await request.post('/api/v1/fatigue-entries', {
        data: {
          fatigueLevel: 5,
          entryDate: todayNz,
          occurredAt: nzToIso(todayNz, '13:00'),
          notes: 'Needs time fix',
        },
      })
    ).json()) as { id: string };

    await request.post('/api/v1/activity-logs', {
      data: {
        activityName: 'Afternoon Errands',
        kind: 'draining',
        activityDate: todayNz,
        startedAt: nzToIso(todayNz, '14:00'),
        endedAt: nzToIso(todayNz, '15:00'),
        endFatigueCheckIn: { mode: 'existing', fatigueEntryId: tooEarlyEnd.id },
      },
    });

    await page.getByTestId('data-check-refresh-btn').click();
    const conflictCard = page.locator('[data-issue-code="checkin_time_conflicts_with_activity"]');
    await expect(conflictCard).toBeVisible();
    await conflictCard.getByTestId(`data-check-edit-fatigue-${tooEarlyEnd.id}`).click();
    await expect(page.getByTestId('edit-fatigue-modal')).toBeVisible();
    await page.getByLabel('Edit fatigue time', { exact: true }).fill('15:00');
    await page.getByTestId('save-edit-fatigue').click();

    await expect(page.getByTestId('data-check-all-clear')).toBeVisible();
  });
});
