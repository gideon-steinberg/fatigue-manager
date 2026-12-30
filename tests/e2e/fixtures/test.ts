import { test as base, expect } from '@playwright/test';
import { resetTestDb } from './db.js';

export interface RuntimeHygieneController {
  allowStatus: (status: number) => void;
  allowConsolePattern: (pattern: RegExp) => void;
}

interface E2EFixtures {
  runtimeHygiene: RuntimeHygieneController;
}

export const test = base.extend<E2EFixtures>({
  runtimeHygiene: [
    async ({ page }, use) => {
      await resetTestDb();

      const allowedStatuses = new Set<number>();
      const allowedConsolePatterns: RegExp[] = [];

      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      const networkErrors: string[] = [];

      page.on('pageerror', (err) => {
        pageErrors.push(err.message);
      });

      page.on('console', (msg) => {
        if (msg.type() !== 'error') {
          return;
        }
        const text = msg.text();
        if (allowedConsolePatterns.some((pattern) => pattern.test(text))) {
          return;
        }
        consoleErrors.push(text);
      });

      page.on('requestfailed', (request) => {
        const failureText = request.failure()?.errorText ?? 'unknown failure';
        if (failureText.includes('ERR_ABORTED')) {
          return;
        }
        networkErrors.push(`${request.method()} ${request.url()} -> ${failureText}`);
      });

      page.on('response', (response) => {
        const url = response.url();
        const status = response.status();
        if (url.includes('/api/') && status >= 400 && !allowedStatuses.has(status)) {
          networkErrors.push(`${response.request().method()} ${url} -> HTTP ${status}`);
        }
      });

      const controller: RuntimeHygieneController = {
        allowStatus: (status: number) => {
          allowedStatuses.add(status);
          // Chromium automatically logs a console error for any >= 400 fetch response
          allowedConsolePatterns.push(
            new RegExp(
              `Failed to load resource: the server responded with a status of ${status}\\b`,
            ),
          );
        },
        allowConsolePattern: (pattern: RegExp) => {
          allowedConsolePatterns.push(pattern);
        },
      };

      await use(controller);

      const failures: string[] = [];
      if (pageErrors.length > 0) {
        failures.push(`Uncaught page errors:\n  - ${pageErrors.join('\n  - ')}`);
      }
      if (consoleErrors.length > 0) {
        failures.push(`Console errors:\n  - ${consoleErrors.join('\n  - ')}`);
      }
      if (networkErrors.length > 0) {
        failures.push(`Unexpected network errors:\n  - ${networkErrors.join('\n  - ')}`);
      }

      expect(failures, failures.join('\n')).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
