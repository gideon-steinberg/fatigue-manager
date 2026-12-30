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

test.describe('Phase 1 — Daily Factors & Daily Context (FR-7, FR-8)', () => {
  test('manages reusable daily factors, logs single-day context on / with Undo, and edits/deletes on /today', async ({
    page,
    runtimeHygiene,
  }) => {
    runtimeHygiene.allowStatus(409);

    // Manage Daily Factors on /library
    await page.goto('/library');
    await page.getByTestId('library-tab-factors').click();
    await expect(page.getByTestId('daily-factors-tab')).toBeVisible();

    await page.getByLabel('Factor name').fill('Illness');
    await page.getByLabel('Factor category').fill('Health');
    await page.getByTestId('create-daily-factor-btn').click();
    await expect(page.getByTestId('daily-factors-tab')).toContainText('Illness');

    // Duplicate active factor rejected with 409
    await page.getByLabel('Factor name').fill('  illness  ');
    await page.getByTestId('create-daily-factor-btn').click();
    await expect(page.getByTestId('daily-factor-form-error')).toContainText('already exists');

    // Go to / and verify Daily Context is collapsed by default
    await page.getByRole('link', { name: 'Log' }).click();
    const toggle = page.getByTestId('daily-context-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('daily-context-panel')).toHaveCount(0);

    // Expand and log reusable factor "Illness"
    await toggle.click();
    await expect(page.getByTestId('daily-context-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Illness', exact: true }).click();
    await page.getByLabel('Daily context notes').fill('Mild head cold');
    await page.getByTestId('submit-daily-context').click();
    await expect(page.getByTestId('toast-banner')).toContainText('"Illness" saved');

    // Log a one-off label and immediately Undo it
    await page.getByLabel('Daily context label').fill('Accidental context');
    await page.getByTestId('submit-daily-context').click();
    await expect(page.getByTestId('toast-banner')).toContainText('"Accidental context" saved');
    await page.getByTestId('toast-undo-button').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Entry undone');

    // Log a one-off label with "Also save as reusable factor"
    await page.getByLabel('Daily context label').fill('High stress');
    await page.getByLabel('Also save as reusable factor').check();
    await page.getByLabel('Daily context notes').fill('Work deadline');
    await page.getByTestId('submit-daily-context').click();
    await expect(page.getByTestId('toast-banner')).toContainText('"High stress" saved');

    // Verify pills appear on /today, edit & delete, persist across reload
    await page.getByRole('link', { name: 'Today' }).click();
    const ctxSection = page.getByTestId('today-daily-context');
    await expect(ctxSection).toContainText('Illness');
    await expect(ctxSection).toContainText('Mild head cold');
    await expect(ctxSection).toContainText('High stress');
    await expect(ctxSection).toContainText('Work deadline');
    await expect(ctxSection).not.toContainText('Accidental context');

    // Edit Illness note inline
    await page.getByRole('button', { name: 'Edit Illness' }).click();
    await page.getByLabel('Edit context notes').fill('Recovering');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(ctxSection).toContainText('Recovering');

    // Reload to prove persistence
    await page.reload();
    await expect(page.getByTestId('today-daily-context')).toContainText('Illness');
    await expect(page.getByTestId('today-daily-context')).toContainText('Recovering');
    await expect(page.getByTestId('today-daily-context')).toContainText('High stress');

    // Archive Illness factor template and verify colliding restore 409, while historical entry persists
    await page.getByRole('link', { name: 'Activities & Events' }).click();
    await page.getByTestId('library-tab-factors').click();
    await expect(page.getByTestId('daily-factors-tab')).toContainText('High stress');

    await page.getByRole('button', { name: 'Archive Illness' }).click();
    await page.getByLabel('Factor name').fill('Illness');
    await page.getByTestId('create-daily-factor-btn').click();
    await page.getByLabel('Show archived daily factors').check();
    await page.getByRole('button', { name: 'Restore Illness' }).click();
    await expect(page.getByTestId('daily-factor-action-error')).toContainText('already exists');

    // Today's historical Illness entry remains intact
    await page.getByRole('link', { name: 'Today' }).click();
    await expect(page.getByTestId('today-daily-context')).toContainText('Illness');

    // Delete High stress entry and confirm across reload
    await page.getByRole('button', { name: 'Delete High stress' }).click();
    await page.reload();
    await expect(page.getByTestId('today-daily-context')).not.toContainText('High stress');
    await expect(page.getByTestId('today-daily-context')).toContainText('Illness');
  });

  test('supports idempotent Copy from yesterday across templated and ad-hoc entries', async ({
    page,
    request,
  }) => {
    const todayNz = getTodayNz();
    const yesterdayNz = addDaysIso(todayNz, -1);

    // Seed a reusable factor "Illness" and two yesterday entries (1 templated, 1 ad-hoc)
    const factorRes = await request.post('/api/v1/daily-factor-templates', {
      data: { name: 'Illness', category: 'Health' },
    });
    const factor = (await factorRes.json()) as { id: string };

    await request.post('/api/v1/daily-context', {
      data: { entryDate: yesterdayNz, factorTemplateId: factor.id, notes: 'Sore throat' },
    });
    await request.post('/api/v1/daily-context', {
      data: { entryDate: yesterdayNz, label: 'Poor air quality' },
    });

    // Pre-log an ad-hoc lowercase "illness" today to verify cross-template/ad-hoc deduplication
    await request.post('/api/v1/daily-context', {
      data: { entryDate: todayNz, label: 'illness' },
    });

    // Open / -> expand Daily Context -> click Copy from yesterday
    await page.goto('/');
    await page.getByTestId('daily-context-toggle').click();
    const copyBtn = page.getByTestId('copy-yesterday-context-btn');
    await expect(copyBtn).toBeVisible();
    await expect(copyBtn).toContainText('Illness');
    await expect(copyBtn).toContainText('Poor air quality');

    await copyBtn.click();
    await expect(page.getByTestId('toast-banner')).toContainText('Copied 1 factor from yesterday');

    // Second click is idempotent (0 new duplicates)
    await copyBtn.click();
    await expect(page.getByTestId('toast-banner')).toContainText(
      "Yesterday's factors are already logged",
    );

    // Verify exact 2 entries exist for today on /today after reload
    await page.getByRole('link', { name: 'Today' }).click();
    await page.reload();
    const pills = page.locator('[data-testid^="today-context-pill-"]');
    await expect(pills).toHaveCount(2);
    await expect(page.getByTestId('today-daily-context')).toContainText('illness');
    await expect(page.getByTestId('today-daily-context')).toContainText('Poor air quality');
  });
});
