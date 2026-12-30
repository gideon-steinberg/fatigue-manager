import { test, expect } from '../fixtures/test.js';

test.describe('Phase 1 — Activity Library & Daily Activity Logging (FR-2, FR-3, FR-7)', () => {
  test('manages draining & restorative templates, duplicate 409 conflicts, archive/restore, and snapshot preservation', async ({
    page,
    runtimeHygiene,
  }) => {
    runtimeHygiene.allowStatus(409);

    await page.goto('/library');
    await expect(page.getByTestId('activity-library-tab')).toBeVisible();

    // Create a draining template WITH defaultImpact and category
    await page.getByLabel('Template name').fill('Grocery shopping');
    await page.getByLabel('Template polarity').selectOption('draining');
    await page.getByLabel('Template default impact').selectOption('3');
    await page.getByLabel('Template category').fill('Errands');
    await page.getByLabel('Template default duration').fill('45');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Grocery shopping');

    // Create a restorative template WITHOUT defaultImpact
    await page.getByLabel('Template name').fill('Quiet rest');
    await page.getByLabel('Template polarity').selectOption('restorative');
    await page.getByLabel('Template default impact').selectOption('');
    await page.getByLabel('Template category').fill('Rest');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Quiet rest');
    await expect(page.getByTestId('activity-library-tab')).toContainText('Impact unset');

    // Duplicate active (name, kind) including whitespace variant -> 409 inline error
    await page.getByLabel('Template name').fill('  grocery shopping  ');
    await page.getByLabel('Template polarity').selectOption('draining');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-template-form-error')).toContainText('already exists');

    // Same name across opposite polarity IS allowed
    await page.getByLabel('Template name').fill('Grocery shopping');
    await page.getByLabel('Template polarity').selectOption('restorative');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Activity template saved');

    // Quick-log from / using template without defaultImpact (requires picking impact)
    await page.getByRole('link', { name: 'Log' }).click();
    await page.getByTestId('activity-kind-restorative').click();
    await page.getByRole('button', { name: /Quiet rest/ }).click();
    // Clicking Log without selecting impact shows inline validation
    await page.getByTestId('submit-activity-log').click();
    await expect(page.getByTestId('quick-activity-card')).toContainText(
      'Select a recovery level (1–5)',
    );
    await page.getByTestId('activity-impact-4').click();
    await page.getByTestId('submit-activity-log').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Quiet rest logged');

    // Log an ad-hoc draining activity with category & "Also save to Activity Library"
    await page.getByTestId('activity-kind-draining').click();
    await page.getByLabel('Activity name').fill('Yard work');
    await page.getByLabel('Also save to Activity Library').check();
    await page.getByTestId('activity-impact-5').click();
    await page.getByTestId('activity-optional-toggle').click();
    await page.getByLabel('Activity category').fill('Physical');
    await page.getByLabel('Activity duration (minutes)').fill('60');
    await page.getByTestId('submit-activity-log').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Yard work logged');

    // Verify Yard work was saved to library, rename & archive Quiet rest, verify colliding restore 409
    await page.getByRole('link', { name: 'Activities & Events' }).click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Yard work');

    // Edit Quiet rest name + category, then archive it
    await page.getByRole('button', { name: 'Edit Quiet rest' }).click();
    await page.getByLabel('Edit template name').fill('Afternoon nap');
    await page.getByLabel('Edit template category').fill('Recovery');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Afternoon nap');

    await page.getByRole('button', { name: 'Archive Afternoon nap' }).click();
    // Create active "Afternoon nap" restorative, then try to restore archived one -> 409
    await page.getByLabel('Template name').fill('Afternoon nap');
    await page.getByLabel('Template polarity').selectOption('restorative');
    await page.getByTestId('create-activity-template-btn').click();

    await page.getByLabel('Show archived activity templates').check();
    await page.getByRole('button', { name: 'Restore Afternoon nap' }).click();
    await expect(page.getByTestId('activity-template-action-error')).toContainText(
      'already exists',
    );

    // Historical snapshot on /today MUST still show original "Quiet rest" and "Rest" category after reload
    await page.getByRole('link', { name: 'Today' }).click();
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).toContainText('Quiet rest');
    await expect(page.getByTestId('today-log-feed')).toContainText('Rest');
    await expect(page.getByTestId('today-log-feed')).toContainText('Yard work');
    await expect(page.getByTestId('today-log-feed')).toContainText('Physical');
  });

  test('supports Start Now -> calm in-progress card across reload -> 409 single-active conflict -> Finish & Discard flows', async ({
    page,
    runtimeHygiene,
  }) => {
    runtimeHygiene.allowStatus(409);

    await page.goto('/');

    // Switch to Start Now mode and start a draining activity without rating
    await page.getByTestId('activity-mode-start').click();
    await page.getByLabel('Activity name').fill('Deep focus coding');
    await page.getByLabel('Start activity category').fill('Cognitive');
    await page.getByTestId('submit-start-activity').click();

    // Calm In-Progress card appears with "Started HH:mm" (no seconds/ticking stopwatch)
    const card = page.getByTestId('in-progress-activity-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Deep focus coding');
    await expect(card).toContainText('Cognitive');
    const startedText = await page.getByTestId('in-progress-started-at').innerText();
    expect(startedText).toMatch(/Started\s+\d{2}:\d{2}$/);
    await expect(page.getByTestId('sidebar-in-progress-dot')).toBeVisible();

    // Persists across full page reload
    await page.reload();
    await expect(page.getByTestId('in-progress-activity-card')).toContainText('Deep focus coding');

    // Attempting to start a second activity triggers 409 conflict & calm prompt
    await page.getByTestId('activity-mode-start').click();
    await page.getByLabel('Activity name').fill('Second activity');
    const conflictPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/activity-logs/start') && res.status() === 409,
    );
    await page.getByTestId('submit-start-activity').click();
    await conflictPromise;
    await expect(page.getByTestId('active-activity-conflict')).toContainText(
      'Finish or discard "Deep focus coding"',
    );

    // Finish the active activity with actual impact 4 and notes
    await page.getByTestId('finish-in-progress-button').click();
    const modal = page.getByTestId('finish-activity-modal');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('finish-auto-duration')).toContainText(
      'Auto-calculated duration:',
    );
    await page.getByTestId('finish-impact-4').click();
    await page.getByLabel('Finish notes').fill('Long session');
    await page.getByTestId('confirm-finish-activity').click();

    await expect(page.getByTestId('in-progress-activity-card')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-in-progress-dot')).toHaveCount(0);

    // Verify completed entry appears on /today and persists across reload
    await page.getByRole('link', { name: 'Today' }).click();
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).toContainText('Deep focus coding');
    await expect(page.getByTestId('today-log-feed')).toContainText('Drain 4');
    await expect(page.getByTestId('today-log-feed')).toContainText('Cognitive');
    await expect(page.getByTestId('today-log-feed')).toContainText('Long session');

    // Start another activity and Discard it cleanly -> never appears on /today
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await page.getByTestId('activity-mode-start').click();
    await page.getByLabel('Activity name').fill('Accidental start');
    await page.getByTestId('submit-start-activity').click();
    await expect(page.getByTestId('in-progress-activity-card')).toContainText('Accidental start');

    await page.getByTestId('discard-in-progress-button').click();
    await expect(page.getByTestId('in-progress-activity-card')).toHaveCount(0);

    await page.getByRole('link', { name: 'Today' }).click();
    await expect(page.getByTestId('today-log-feed')).not.toContainText('Accidental start');
  });
});
