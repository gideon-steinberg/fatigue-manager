import { test, expect } from '../fixtures/test.js';

test.describe('Phase 0 smoke and application shell', () => {
  test('loads logging-only Log screen at / with en-NZ locale and no login gate', async ({
    page,
  }) => {
    const response = await page.goto('/');
    expect(response).not.toBeNull();
    expect(response!.status()).toBe(200);

    // index.html must serve Cache-Control: no-store so F5 after rebuild loads fresh assets
    const cacheControl = response!.headers()['cache-control'] ?? '';
    expect(cacheControl.toLowerCase()).toContain('no-store');

    // <html lang="en-NZ"> is set
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-NZ');

    // Logging-only Log screen controls (no feeds, upcoming events, or banners)
    await expect(page.getByRole('heading', { name: 'Log' })).toBeVisible();
    await expect(page.getByTestId('quick-fatigue-card')).toBeVisible();
    await expect(page.getByTestId('quick-activity-card')).toBeVisible();

    const dailyContextToggle = page.getByTestId('daily-context-toggle');
    await expect(dailyContextToggle).toBeVisible();
    await expect(dailyContextToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('daily-context-panel')).toHaveCount(0);

    // Date renders in en-NZ day-first format (e.g., "Thu, 31 Dec"), never en-US ("Dec 31")
    const dateText = await page.getByTestId('nz-current-date').innerText();
    expect(dateText).toMatch(/^[A-Za-z]{3},\s+\d{1,2}\s+[A-Za-z]{3,4}$/);
  });

  test('navigates across all 6 MVP routes and handles Nginx SPA deep-link reloads', async ({
    page,
  }) => {
    await page.goto('/');

    const routes: Array<{ link: string; path: string; heading: string }> = [
      { link: 'Today', path: '/today', heading: 'Today' },
      { link: 'Timeline', path: '/timeline', heading: 'Timeline' },
      { link: 'Data Check', path: '/data-check', heading: 'Data Check' },
      { link: 'Activities & Events', path: '/library', heading: 'Activities & Events' },
      { link: 'Settings & Data', path: '/settings', heading: 'Settings & Data' },
      { link: 'Log', path: '/', heading: 'Log' },
    ];

    for (const route of routes) {
      await page.getByRole('link', { name: route.link, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${route.path === '/' ? '/$' : `${route.path}$`}`));
      await expect(page.getByRole('heading', { name: route.heading, exact: true })).toBeVisible();

      // App-wide wide desktop container (~1600px on 1920x1080) with zero horizontal overflow
      const containerBox = await page.getByTestId('layout-content-container').boundingBox();
      expect(containerBox).not.toBeNull();
      expect(containerBox!.width).toBeGreaterThanOrEqual(1500);
      expect(containerBox!.width).toBeLessThanOrEqual(1600);
      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasHorizontalOverflow).toBe(false);
    }

    // Verify Settings shows healthy API connection via Nginx /api proxy
    await page.getByRole('link', { name: 'Settings & Data', exact: true }).click();
    await expect(page.getByTestId('api-health-status')).toHaveText('ok (connected)');

    // Deep-link reload on /today, /timeline, and /data-check succeeds via Nginx SPA fallback
    await page.goto('/today');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();

    await page.goto('/timeline');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Timeline', exact: true })).toBeVisible();

    await page.goto('/data-check');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Data Check', exact: true })).toBeVisible();
  });

  test('exposes /api/v1/health and /api/v1/openapi.json through Nginx proxy', async ({
    request,
  }) => {
    const healthRes = await request.get('/api/v1/health');
    expect(healthRes.status()).toBe(200);
    expect(await healthRes.json()).toEqual({ status: 'ok', db: 'connected' });

    const openApiRes = await request.get('/api/v1/openapi.json');
    expect(openApiRes.status()).toBe(200);
    const spec = (await openApiRes.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/v1/health']).toBeDefined();
  });
});
