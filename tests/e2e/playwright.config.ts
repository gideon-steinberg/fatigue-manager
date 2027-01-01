import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './specs',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/results.json' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://fatigue-web',
    viewport: { width: 1920, height: 1080 },
    timezoneId: 'Pacific/Auckland',
    locale: 'en-NZ',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1920, height: 1080 },
        timezoneId: 'Pacific/Auckland',
        locale: 'en-NZ',
        acceptDownloads: true,
        // Keep browser download staging on container-local /tmp rather than the
        // Windows host bind-mounted test-results/ directory (where Chromium cancels downloads).
        launchOptions: {
          downloadsPath: '/tmp/playwright-downloads',
        },
      },
    },
  ],
});
