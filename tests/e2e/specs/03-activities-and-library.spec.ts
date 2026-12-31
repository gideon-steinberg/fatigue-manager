import { test, expect } from '../fixtures/test.js';

test.describe('Phase 1.5 — Activity Library & Linked Fatigue Check-Ins (FR-2, FR-3, FR-7)', () => {
  test('manages draining, restorative & neutral templates, duplicate 409 conflicts, back-to-back check-in sharing, 1-click Undo, and snapshot preservation', async ({
    page,
    request,
    runtimeHygiene,
  }) => {
    runtimeHygiene.allowStatus(409);

    await page.goto('/library');
    await expect(page.getByTestId('activity-library-tab')).toBeVisible();

    // Create draining, restorative, and neutral templates (no 1-5 impact field)
    await page.getByLabel('Template name').fill('Grocery shopping');
    await page.getByLabel('Template expected outcome').selectOption('draining');
    await page.getByLabel('Template category').fill('Errands');
    await page.getByLabel('Template default duration').fill('45');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Grocery shopping');

    await page.getByLabel('Template name').fill('Quiet rest');
    await page.getByLabel('Template expected outcome').selectOption('restorative');
    await page.getByLabel('Template category').fill('Rest');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Quiet rest');

    await page.getByLabel('Template name').fill('Light reading');
    await page.getByLabel('Template expected outcome').selectOption('neutral');
    await page.getByLabel('Template category').fill('Leisure');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Light reading');
    await expect(page.getByTestId('activity-library-tab')).toContainText('~ Neutral');

    // Duplicate active (name, kind) including whitespace variant -> 409 inline error
    await page.getByLabel('Template name').fill('  grocery shopping  ');
    await page.getByLabel('Template expected outcome').selectOption('draining');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('activity-template-form-error')).toContainText('already exists');

    // Same name across different expected outcome IS allowed
    await page.getByLabel('Template name').fill('Grocery shopping');
    await page.getByLabel('Template expected outcome').selectOption('neutral');
    await page.getByTestId('create-activity-template-btn').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Activity template saved');

    // Navigate to / and switch to Log Completed to log Activity 1 (Quiet rest) requiring mandatory ending check-in
    await page.getByRole('link', { name: 'Log' }).click();
    await page.getByTestId('activity-mode-completed').click();
    await page.getByTestId('activity-kind-restorative').click();
    await page.getByRole('button', { name: /Quiet rest/ }).click();

    // Clicking Log without ending check-in shows calm inline validation
    await page.getByTestId('submit-activity-log').click();
    await expect(page.getByTestId('quick-activity-card')).toContainText(
      'Select a fatigue level (1–10)',
    );

    // Record inline starting check-in (6) and ending check-in (4)
    await page.getByTestId('activity-start-checkin-toggle').click();
    await page.getByTestId('activity-start-checkin-level-6').click();
    await page.getByTestId('activity-end-checkin-level-4').click();

    const act1Promise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/activity-logs') && res.request().method() === 'POST',
    );
    await page.getByTestId('submit-activity-log').click();
    const act1Data = (await (await act1Promise).json()) as {
      activity: { id: string; endFatigueEntryId: string };
      createdFatigueEntryIds: string[];
    };
    expect(act1Data.createdFatigueEntryIds).toHaveLength(2);
    await expect(page.getByTestId('toast-banner')).toContainText('Quiet rest logged');

    // Back-to-back sharing + 1-click Undo test:
    // Log Activity 2 (neutral, ad-hoc) attaching Activity 1's ending check-in as start + new ending check-in (5),
    // then click Undo -> deletes Activity 2 and its new end check-in (5), while PRESERVING Activity 1's check-in (4)!
    await page.getByTestId('activity-kind-neutral').click();
    await page.getByLabel('Activity name').fill('Short call');
    await page.getByTestId('activity-start-checkin-toggle').click();
    await page.getByTestId('activity-start-checkin-mode-existing').click();
    await page
      .getByTestId(`activity-start-checkin-existing-${act1Data.activity.endFatigueEntryId}`)
      .click();
    await page.getByTestId('activity-end-checkin-level-5').click();

    const act2Promise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/activity-logs') && res.request().method() === 'POST',
    );
    await page.getByTestId('submit-activity-log').click();
    const act2Data = (await (await act2Promise).json()) as {
      activity: { id: string; endFatigueEntryId: string };
      createdFatigueEntryIds: string[];
    };
    expect(act2Data.createdFatigueEntryIds).toEqual([act2Data.activity.endFatigueEntryId]);
    await expect(page.getByTestId('toast-banner')).toContainText('Short call logged');

    // Click Undo on toast -> wait for both activity delete and created check-in delete
    const undoActDelete = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/activity-logs/${act2Data.activity.id}`) &&
        res.request().method() === 'DELETE',
    );
    const undoCheckInDelete = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/v1/fatigue-entries/${act2Data.activity.endFatigueEntryId}`) &&
        res.request().method() === 'DELETE',
    );
    await page.getByTestId('toast-undo-button').click();
    expect((await undoActDelete).status()).toBe(204);
    expect((await undoCheckInDelete).status()).toBe(204);

    // Verify Activity 1's shared check-in still exists and Short call is gone
    const fatigueAfterUndo = (await (await request.get('/api/v1/fatigue-entries')).json()) as {
      items: Array<{ id: string }>;
    };
    expect(fatigueAfterUndo.items.map((f) => f.id)).toContain(act1Data.activity.endFatigueEntryId);
    expect(fatigueAfterUndo.items.map((f) => f.id)).not.toContain(
      act2Data.activity.endFatigueEntryId,
    );

    // Log an ad-hoc draining activity with category, same-day estimated times (NO manual duration input), & "Also save to Activity Library"
    await page.getByTestId('activity-kind-draining').click();
    await page.getByLabel('Activity name').fill('Yard work');
    await page.getByLabel('Also save to Activity Library').check();
    await page.getByTestId('activity-end-checkin-level-8').click();
    await page.getByTestId('activity-optional-toggle').click();
    await expect(page.getByLabel('Activity duration (minutes)')).toHaveCount(0);
    await expect(page.getByLabel(/time of day/i)).toHaveCount(0);
    await expect(page.getByLabel(/crash|pem/i)).toHaveCount(0);
    await page.getByLabel('Activity category').fill('Physical');
    await page.getByLabel('Activity start time').fill('14:00');
    await page.getByLabel('Activity end time').fill('15:00');
    await expect(page.getByTestId('quick-activity-auto-duration')).toContainText(
      'Auto-calculated duration: 60 min',
    );
    await page.getByTestId('activity-times-estimated').check();
    await page.getByTestId('submit-activity-log').click();
    await expect(page.getByTestId('toast-banner')).toContainText('Yard work logged');

    // Verify Yard work was saved to library, rename & archive Quiet rest, verify colliding restore 409
    await page.getByRole('link', { name: 'Activities & Events' }).click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Yard work');

    await page.getByRole('button', { name: 'Edit Quiet rest' }).click();
    await page.getByLabel('Edit template name').fill('Afternoon nap');
    await page.getByLabel('Edit template category').fill('Recovery');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByTestId('activity-library-tab')).toContainText('Afternoon nap');

    await page.getByRole('button', { name: 'Archive Afternoon nap' }).click();
    await page.getByLabel('Template name').fill('Afternoon nap');
    await page.getByLabel('Template expected outcome').selectOption('restorative');
    await page.getByTestId('create-activity-template-btn').click();

    await page.getByLabel('Show archived activity templates').check();
    await page.getByRole('button', { name: 'Restore Afternoon nap' }).click();
    await expect(page.getByTestId('activity-template-action-error')).toContainText(
      'already exists',
    );

    // Historical snapshot on /today MUST still show original "Quiet rest" (Fatigue 6 → 4) and "Rest" category after reload,
    // and "Yard work" MUST show estimated time range (~14:00–15:00), est. badge, and auto-calculated 60m duration
    await page.getByRole('link', { name: 'Today' }).click();
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).toContainText('Quiet rest');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 6 → 4 (−2)');
    await expect(page.getByTestId('today-log-feed')).toContainText('Rest');
    await expect(page.getByTestId('today-log-feed')).toContainText('Yard work');
    await expect(page.getByTestId('today-log-feed')).toContainText('~14:00–15:00');
    await expect(page.getByTestId('today-log-feed')).toContainText('est.');
    await expect(page.getByTestId('today-log-feed')).toContainText('End fatigue: 8 · 60m');
    await expect(page.getByTestId('today-log-feed')).toContainText('Physical');

    // Editing Yard work via EditActivityModal has no manual duration or time-of-day input and updates times & estimated toggle cleanly
    await page.getByRole('button', { name: 'Edit Yard work' }).click();
    await expect(page.getByTestId('edit-activity-modal')).toBeVisible();
    await expect(page.getByLabel(/duration/i)).toHaveCount(0);
    await expect(page.getByLabel(/time of day/i)).toHaveCount(0);
    await page.getByLabel('Edit activity end time').fill('15:30');
    await expect(page.getByTestId('edit-activity-auto-duration')).toContainText(
      'Auto-calculated duration: 90 min',
    );
    await page.getByTestId('edit-activity-times-estimated').uncheck();
    await page.getByTestId('save-edit-activity').click();
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).toContainText('14:00–15:30');
    await expect(page.getByTestId('today-log-feed')).toContainText('End fatigue: 8 · 90m');
  });

  test('supports Start Now with optional start check-in -> calm in-progress card across reload -> 409 conflict -> Finish & Discard preserving check-ins', async ({
    page,
    request,
    runtimeHygiene,
  }) => {
    runtimeHygiene.allowStatus(409);

    await page.goto('/');

    // Start Now is selected by default on the left of Log Completed; start a draining activity WITH an optional starting check-in (4)
    const startModeBtn = page.getByTestId('activity-mode-start');
    const completedModeBtn = page.getByTestId('activity-mode-completed');
    await expect(startModeBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(completedModeBtn).toHaveAttribute('aria-pressed', 'false');
    const [startBox, completedBox] = await Promise.all([
      startModeBtn.boundingBox(),
      completedModeBtn.boundingBox(),
    ]);
    expect(startBox).not.toBeNull();
    expect(completedBox).not.toBeNull();
    expect(startBox!.x).toBeLessThan(completedBox!.x);

    await page.getByLabel('Activity name').fill('Deep focus coding');
    await page.getByTestId('activity-start-checkin-toggle').click();
    await page.getByTestId('activity-start-checkin-level-4').click();
    await page.getByLabel('Start activity category').fill('Cognitive');
    await page.getByTestId('submit-start-activity').click();

    // Calm In-Progress card appears with "Started HH:mm" (no ticking stopwatch) and "Start fatigue: 4"
    const card = page.getByTestId('in-progress-activity-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Deep focus coding');
    await expect(card).toContainText('Cognitive');
    await expect(page.getByTestId('in-progress-start-fatigue')).toContainText('Start fatigue: 4');
    const startedText = await page.getByTestId('in-progress-started-at').innerText();
    expect(startedText).toMatch(/Started\s+\d{2}:\d{2}$/);
    await expect(page.getByTestId('sidebar-in-progress-dot')).toBeVisible();

    // Persists across full page reload
    await page.reload();
    await expect(page.getByTestId('in-progress-activity-card')).toContainText('Deep focus coding');
    await expect(page.getByTestId('in-progress-start-fatigue')).toContainText('Start fatigue: 4');

    // Attempting to start a second activity triggers 409 conflict & calm prompt (Start Now is default after reload)
    await expect(page.getByTestId('activity-mode-start')).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Activity name').fill('Second activity');
    const conflictPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/activity-logs/start') && res.status() === 409,
    );
    await page.getByTestId('submit-start-activity').click();
    await conflictPromise;
    await expect(page.getByTestId('active-activity-conflict')).toContainText(
      'Finish or discard "Deep focus coding"',
    );

    // Finish the active activity with mandatory ending check-in (7), estimated times toggle, and no manual duration input
    await page.getByTestId('finish-in-progress-button').click();
    const modal = page.getByTestId('finish-activity-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel(/duration/i)).toHaveCount(0);
    await expect(page.getByTestId('finish-auto-duration')).toContainText(
      'Auto-calculated duration:',
    );
    await page.getByTestId('finish-times-estimated').check();
    await page.getByTestId('finish-end-checkin-level-7').click();
    await page.getByLabel('Finish notes').fill('Long session');
    await page.getByTestId('confirm-finish-activity').click();

    await expect(page.getByTestId('in-progress-activity-card')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-in-progress-dot')).toHaveCount(0);

    // Verify completed entry appears on /today with start->end fatigue summary, est. badge, AND linked check-ins across reload
    await page.getByRole('link', { name: 'Today' }).click();
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).toContainText('Deep focus coding');
    await expect(page.getByTestId('today-log-feed')).toContainText('est.');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 4 → 7 (+3)');
    await expect(page.getByTestId('today-log-feed')).toContainText('Start · Deep focus coding');
    await expect(page.getByTestId('today-log-feed')).toContainText('End · Deep focus coding');
    await expect(page.getByTestId('today-log-feed')).toContainText('Cognitive');
    await expect(page.getByTestId('today-log-feed')).toContainText('Long session');

    // Deleting the completed activity keeps its linked check-ins intact as standalone check-ins
    await page.getByRole('button', { name: 'Delete Deep focus coding' }).click();
    await page.reload();
    await expect(page.getByTestId('today-log-feed')).not.toContainText('Deep focus coding');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 4');
    await expect(page.getByTestId('today-log-feed')).toContainText('Fatigue 7');

    // Start another activity with a starting check-in and Discard it -> removes activity while PRESERVING start check-in
    await page.getByRole('link', { name: 'Log', exact: true }).click();
    await expect(page.getByTestId('activity-mode-start')).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Activity name').fill('Accidental start');
    await page.getByTestId('activity-start-checkin-toggle').click();
    await page.getByTestId('activity-start-checkin-level-3').click();
    await page.getByTestId('activity-start-checkin-notes').fill('Preserved after discard');
    await page.getByTestId('submit-start-activity').click();
    await expect(page.getByTestId('in-progress-activity-card')).toContainText('Accidental start');

    await page.getByTestId('discard-in-progress-button').click();
    await expect(page.getByTestId('in-progress-activity-card')).toHaveCount(0);

    const checkIns = (await (await request.get('/api/v1/fatigue-entries')).json()) as {
      items: Array<{ notes: string | null }>;
    };
    expect(checkIns.items.some((e) => e.notes === 'Preserved after discard')).toBe(true);
  });

  test('retires the temporary /migration route cleanly in Stage 2 and shows no migration UI', async ({
    page,
  }) => {
    await page.goto('/migration');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('quick-fatigue-card')).toBeVisible();
    await expect(page.getByTestId('sidebar-migration-link')).toHaveCount(0);

    await page.goto('/today');
    await expect(page.getByTestId('today-migration-banner')).toHaveCount(0);
    await expect(page.getByTestId('sidebar-migration-link')).toHaveCount(0);
  });
});
