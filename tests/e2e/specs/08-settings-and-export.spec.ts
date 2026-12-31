import fs from 'node:fs/promises';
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

test.describe('Phase 3 — Settings, Persisted Theme & One-Way JSON/CSV Exports (FR-6, FR-8, NFR-7, NFR-12)', () => {
  test('persists light/dark theme across reloads and downloads valid JSON and CSV exports for all datasets', async ({
    page,
    request,
  }) => {
    const todayNz = getTodayNz();

    // Seed representative data across all MVP entities
    const factorTmpl = (await (
      await request.post('/api/v1/daily-factor-templates', {
        data: { name: 'Illness', category: 'Health' },
      })
    ).json()) as { id: string };

    await request.post('/api/v1/daily-context', {
      data: {
        entryDate: todayNz,
        factorTemplateId: factorTmpl.id,
        notes: 'Mild cold, resting',
      },
    });

    await request.post('/api/v1/activity-logs', {
      data: {
        activityName: 'Afternoon walk',
        kind: 'restorative',
        category: 'Physical',
        activityDate: todayNz,
        startedAt: nzDateTimeToIso(todayNz, '13:00'),
        endedAt: nzDateTimeToIso(todayNz, '13:30'),
        timesAreEstimated: true,
        startFatigueCheckIn: { mode: 'new', fatigueLevel: 6 },
        endFatigueCheckIn: { mode: 'new', fatigueLevel: 4, notes: 'Calmer after walk' },
      },
    });

    await request.post('/api/v1/events', {
      data: {
        title: 'Dentist visit',
        eventDate: todayNz,
        startTime: '16:00',
        kind: 'draining',
      },
    });

    // 1. Open /settings and check fixed NZ timezone/locale, health status, and one-way export notice
    await page.goto('/settings');
    await expect(page.getByTestId('settings-timezone')).toHaveText('Pacific/Auckland');
    await expect(page.getByTestId('settings-locale')).toContainText('en-NZ');
    await expect(page.getByTestId('api-health-status')).toHaveText('ok (connected)');
    await expect(page.getByTestId('settings-export-notice')).toContainText('One-way export only');
    await expect(page.getByTestId('settings-export-notice')).toContainText('pg_dump');

    // 2. Toggle theme to Dark, verify DOM attribute & full page reload persistence
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByTestId('theme-option-dark').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('theme-option-dark')).toHaveAttribute('aria-pressed', 'true');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('theme-option-dark')).toHaveAttribute('aria-pressed', 'true');

    // 3. Download JSON export and validate complete snapshot structure
    const jsonDownloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-json-btn').click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toMatch(/^fatigue-manager-export-\d{8}-\d{6}\.json$/);
    const jsonPath = await jsonDownload.path();
    expect(jsonPath).not.toBeNull();
    const parsedJson = JSON.parse(await fs.readFile(jsonPath!, 'utf8')) as {
      schemaVersion: number;
      timezone: string;
      locale: string;
      settings: { theme: string };
      dailyFactorTemplates: Array<{ name: string }>;
      dailyContextEntries: Array<{ label: string }>;
      fatigueEntries: Array<{ fatigueLevel: number }>;
      activityLogs: Array<{ activityName: string; timesAreEstimated: boolean }>;
      upcomingEvents: Array<{ title: string }>;
    };
    expect(parsedJson.schemaVersion).toBe(1);
    expect(parsedJson.timezone).toBe('Pacific/Auckland');
    expect(parsedJson.locale).toBe('en-NZ');
    expect(parsedJson.settings.theme).toBe('dark');
    expect(parsedJson.dailyFactorTemplates.some((f) => f.name === 'Illness')).toBe(true);
    expect(parsedJson.dailyContextEntries.some((d) => d.label === 'Illness')).toBe(true);
    expect(parsedJson.fatigueEntries.length).toBeGreaterThanOrEqual(2);
    expect(
      parsedJson.activityLogs.some(
        (a) => a.activityName === 'Afternoon walk' && a.timesAreEstimated === true,
      ),
    ).toBe(true);
    expect(parsedJson.upcomingEvents.some((e) => e.title === 'Dentist visit')).toBe(true);

    // 4. Download all 4 CSV datasets and validate headers + seeded content
    const csvChecks: Array<{
      dataset: string;
      expectedHeaderFragment: string;
      expectedRowFragment: string;
    }> = [
      {
        dataset: 'fatigue_entries',
        expectedHeaderFragment: 'id,entry_date,occurred_at,recorded_at,fatigue_level,notes',
        expectedRowFragment: 'Calmer after walk',
      },
      {
        dataset: 'activity_logs',
        expectedHeaderFragment: 'times_are_estimated,duration_minutes,start_fatigue_entry_id',
        expectedRowFragment: 'Afternoon walk',
      },
      {
        dataset: 'daily_context_entries',
        expectedHeaderFragment: 'id,entry_date,factor_template_id,label,notes',
        expectedRowFragment: '"Mild cold, resting"',
      },
      {
        dataset: 'upcoming_events',
        expectedHeaderFragment: 'id,event_date,start_time,title,kind',
        expectedRowFragment: 'Dentist visit',
      },
    ];

    for (const check of csvChecks) {
      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId(`export-csv-${check.dataset}`).click();
      const dl = await downloadPromise;
      expect(dl.suggestedFilename()).toMatch(
        new RegExp(`^fatigue-manager-${check.dataset}-\\d{8}-\\d{6}\\.csv$`),
      );
      const csvPath = await dl.path();
      expect(csvPath).not.toBeNull();
      const csvText = await fs.readFile(csvPath!, 'utf8');
      expect(csvText).toContain(check.expectedHeaderFragment);
      expect(csvText).toContain(check.expectedRowFragment);
    }

    // 5. Switch theme back to Light and verify persistence
    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});
