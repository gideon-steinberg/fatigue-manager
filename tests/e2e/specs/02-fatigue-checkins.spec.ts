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

test.describe('Phase 1 — Fatigue Check-Ins (FR-1, FR-7)', () => {
  test('supports 2-click fatigue check-in on / with 1-click Undo toast', async ({
    page,
    request,
  }) => {
    await page.goto('/');

    // 2 clicks: select fatigue level 7 -> Save Entry (no typing)
    await page.getByTestId('fatigue-level-7').click();
    const createPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/fatigue-entries') && res.request().method() === 'POST',
    );
    await page.getByTestId('submit-fatigue-entry').click();
    const createRes = await createPromise;
    expect(createRes.status()).toBe(201);

    // Calm toast with 1-click Undo appears
    await expect(page.getByTestId('toast-banner')).toContainText('Fatigue 7 saved');
    const undoPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/fatigue-entries/') && res.request().method() === 'DELETE',
    );
    await page.getByTestId('toast-undo-button').click();
    expect((await undoPromise).status()).toBe(204);

    // Verify DB is clean after undo
    const listRes = await request.get('/api/v1/fatigue-entries');
    const data = (await listRes.json()) as { items: unknown[] };
    expect(data.items).toHaveLength(0);
  });

  test('logs multiple check-ins with notes (no crash/PEM or time-of-day inputs), edits and deletes on /today, and persists across reload', async ({
    page,
  }) => {
    await page.goto('/');

    // Neither Crash / PEM flare nor Time of day inputs exist
    await expect(page.getByLabel(/crash|pem/i)).toHaveCount(0);
    await page.getByTestId('fatigue-date-toggle').click();
    await expect(page.getByLabel(/time of day/i)).toHaveCount(0);
    await page.getByTestId('fatigue-date-toggle').click();

    // First check-in: level 4
    await page.getByTestId('fatigue-level-4').click();
    await page.getByLabel('Fatigue notes').fill('Steady start');
    await page.getByTestId('submit-fatigue-entry').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Fatigue 4 saved');

    // Second check-in: level 8 with explicit time
    await page.getByTestId('fatigue-level-8').click();
    await page.getByTestId('fatigue-date-toggle').click();
    await page.getByLabel('Check-in time').fill('19:30');
    await page.getByLabel('Fatigue notes').fill('Sensory overload');
    await page.getByTestId('submit-fatigue-entry').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Fatigue 8 saved');

    // Navigate to /today and verify both entries appear without Crash / PEM or time-of-day bucket labels
    await page.getByRole('link', { name: 'Today' }).click();
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 4');
    await expect(page.getByTestId('today-log-feed')).toContainText('Steady start');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 8');
    await expect(page.getByTestId('today-log-feed')).toContainText('19:30');
    await expect(page.getByTestId('today-log-feed')).not.toContainText('Crash / PEM');
    await expect(page.getByTestId('today-log-feed')).toContainText('Sensory overload');

    // Edit the first entry on /today (modal also has no time-of-day or crash inputs)
    const firstEditBtn = page.getByRole('button', { name: 'Edit fatigue check-in' }).first();
    await firstEditBtn.click();
    await expect(page.getByLabel(/time of day/i)).toHaveCount(0);
    await expect(page.getByLabel(/crash|pem/i)).toHaveCount(0);
    await page.getByLabel('Edit fatigue level').selectOption('5');
    await page.getByLabel('Edit fatigue notes').fill('Updated note');
    const patchPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/fatigue-entries/') && res.request().method() === 'PATCH',
    );
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await patchPromise).status()).toBe(200);

    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 5');
    await expect(page.getByTestId('today-log-feed')).toContainText('Updated note');

    // Reload /today to prove persistence from PostgreSQL
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 5');
    await expect(page.getByTestId('today-log-feed')).toContainText('Updated note');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 8');

    // Delete one entry and verify persistence across reload
    const deletePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/fatigue-entries/') && res.request().method() === 'DELETE',
    );
    await page.getByRole('button', { name: 'Delete fatigue check-in' }).first().click();
    expect((await deletePromise).status()).toBe(204);

    await page.reload();
    await expect(page.getByTestId('today-log-feed')).not.toContainText('Updated note');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 8');
  });

  test('supports retroactive fatigue check-in with entryDate as source of truth and preserved audit recordedAt', async ({
    page,
    request,
  }) => {
    const yesterdayNz = addDaysIso(getTodayNz(), -1);
    await page.goto('/');

    await page.getByTestId('fatigue-level-6').click();
    await page.getByTestId('fatigue-date-toggle').click();
    await page.getByLabel('Check-in date').fill(yesterdayNz);
    await page.getByLabel('Fatigue notes').fill('Retroactive entry');

    const createPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/fatigue-entries') && res.request().method() === 'POST',
    );
    await page.getByTestId('submit-fatigue-entry').click();
    const created = (await (await createPromise).json()) as {
      entryDate: string;
      recordedAt: string;
      occurredAt: string | null;
    };

    expect(created.entryDate).toBe(yesterdayNz);
    expect(created.occurredAt).toBeNull();
    // recordedAt audit timestamp is stamped for today (may validly disagree with retroactive entryDate)
    expect(created.recordedAt).toBeTruthy();

    // Retroactive entry belongs to yesterday, so /today stays clean
    await page.getByRole('link', { name: 'Today' }).click();
    await expect(page.getByTestId('today-log-feed')).not.toContainText('Retroactive entry');

    // Querying API by yesterday returns it accurately
    const yestRes = await request.get(
      `/api/v1/fatigue-entries?from=${yesterdayNz}&to=${yesterdayNz}`,
    );
    const yestData = (await yestRes.json()) as { items: Array<{ notes: string }> };
    expect(yestData.items).toHaveLength(1);
    expect(yestData.items[0]?.notes).toBe('Retroactive entry');
  });

  test('blocks deleting an activity ending check-in (409) while allowing deletion of a starting check-in', async ({
    page,
    request,
    runtimeHygiene,
  }) => {
    runtimeHygiene.allowStatus(409);

    const todayNz = getTodayNz();
    const logRes = await request.post('/api/v1/activity-logs', {
      data: {
        activityName: 'Grocery run',
        kind: 'draining',
        activityDate: todayNz,
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 4, notes: 'Before groceries' },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 7, notes: 'After groceries' },
      },
    });
    expect(logRes.status()).toBe(201);
    const { activity } = (await logRes.json()) as {
      activity: { id: string; startFatigueEntryId: string; endFatigueEntryId: string };
    };

    await page.goto('/today');

    // Both check-ins show linked-activity tags
    await expect(page.getByTestId(`today-fatigue-link-${activity.id}-start`)).toContainText(
      'Start · Grocery run',
    );
    await expect(page.getByTestId(`today-fatigue-link-${activity.id}-end`)).toContainText(
      'End · Grocery run',
    );

    // Attempting to delete the ending check-in returns 409 and displays calm inline message naming the activity
    const endItem = page.getByTestId(`today-fatigue-item-${activity.endFatigueEntryId}`);
    const blockedPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/fatigue-entries/${activity.endFatigueEntryId}`) &&
        res.request().method() === 'DELETE',
    );
    await endItem.getByRole('button', { name: 'Delete fatigue check-in' }).click();
    expect((await blockedPromise).status()).toBe(409);
    await expect(page.getByTestId('today-feed-error')).toContainText('Grocery run');
    await expect(endItem).toBeVisible();

    // Deleting the starting check-in succeeds and unlinks cleanly (activity now displays "End fatigue: 7")
    const startItem = page.getByTestId(`today-fatigue-item-${activity.startFatigueEntryId}`);
    const deleteStartPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/fatigue-entries/${activity.startFatigueEntryId}`) &&
        res.request().method() === 'DELETE',
    );
    await startItem.getByRole('button', { name: 'Delete fatigue check-in' }).click();
    expect((await deleteStartPromise).status()).toBe(204);

    await page.reload();
    await expect(page.getByTestId(`today-activity-fatigue-${activity.id}`)).toContainText(
      'End fatigue: 7',
    );
    await expect(
      page.getByTestId(`today-fatigue-item-${activity.startFatigueEntryId}`),
    ).toHaveCount(0);
  });

  test('supports optional check-in clock time in QuickFatigueCard and editing/clearing occurredAt in EditFatigueModal', async ({
    page,
  }) => {
    await page.goto('/');

    // Log a later check-in first (14:30)
    await page.getByTestId('fatigue-level-6').click();
    await page.getByTestId('fatigue-date-toggle').click();
    await page.getByLabel('Check-in time').fill('14:30');
    await page.getByLabel('Fatigue notes').fill('Later check-in');
    await page.getByTestId('submit-fatigue-entry').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Fatigue 6 saved');

    // Log an earlier check-in second (08:15) -> should sort ABOVE 14:30 on /today
    await page.getByTestId('fatigue-level-3').click();
    await page.getByTestId('fatigue-date-toggle').click();
    await page.getByLabel('Check-in time').fill('08:15');
    await page.getByLabel('Fatigue notes').fill('Early check-in');
    await page.getByTestId('submit-fatigue-entry').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Fatigue 3 saved');

    await page.getByRole('link', { name: 'Today' }).click();
    const feedItems = page.locator('[data-testid="today-log-feed"] ul > li');
    await expect(feedItems).toHaveCount(2);
    await expect(feedItems.nth(0)).toContainText('08:15');
    await expect(feedItems.nth(0)).toContainText('Early check-in');
    await expect(feedItems.nth(1)).toContainText('14:30');
    await expect(feedItems.nth(1)).toContainText('Later check-in');

    // Edit the 08:15 entry to 16:00 -> should move BELOW 14:30
    await feedItems.nth(0).getByRole('button', { name: 'Edit fatigue check-in' }).click();
    await expect(page.getByTestId('edit-fatigue-modal')).toBeVisible();
    await page.getByLabel('Edit fatigue time', { exact: true }).fill('16:00');
    await page.getByTestId('save-edit-fatigue').click();

    await expect(feedItems.nth(0)).toContainText('14:30');
    await expect(feedItems.nth(1)).toContainText('16:00');
    await expect(feedItems.nth(1)).toContainText('Early check-in');

    // Clear the time on that entry -> displays untimed marker (—, no 16:00, no time-of-day label)
    await feedItems.nth(1).getByRole('button', { name: 'Edit fatigue check-in' }).click();
    await page.getByTestId('clear-edit-fatigue-time').click();
    await page.getByTestId('save-edit-fatigue').click();
    await expect(feedItems.nth(1)).not.toContainText('16:00');
    await expect(feedItems.nth(1)).toContainText('—');
    await expect(feedItems.nth(1)).not.toContainText('Afternoon');
  });
});
