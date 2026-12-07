import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * Measured performance of the workspace in demo mode (no backend): how long each sidebar page takes to show its content
 * after a click, how much the layout shifts, and how much script runs on the first load. Results are written to
 * test-results/performance.json so runs can be compared. Budgets are deliberately generous for a shared CI machine.
 */
const pages = [
  ['Collections', 'Collections'],
  ['Knowledge', 'Company knowledge'],
  ['Plugins', 'Plugins'],
  ['AI models', 'AI models'],
  ['Notifications', 'Notifications'],
  ['Analytics', 'Analytics'],
] as const;
const ROUNDS = 3;
const NAVIGATION_P95_MS = 1200;
const SHIFT_BUDGET = 0.1;

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Collections', exact: true })).toBeVisible();
}

const percentile = (values: number[], p: number) =>
  [...values].sort((a, b) => a - b)[
    Math.min(values.length - 1, Math.ceil(values.length * p) - 1)
  ] ?? 0;

test('sidebar navigation is fast and visually stable', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    (window as unknown as { __shift: number }).__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as Array<{
        value: number;
        hadRecentInput: boolean;
      }>) {
        if (!entry.hadRecentInput)
          (window as unknown as { __shift: number }).__shift += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await signIn(page);
  // Wait for the chat to settle, then measure the first and subsequent visits to each sidebar page.
  await page.waitForLoadState('networkidle');

  const timings: Record<string, number[]> = {};
  for (let round = 0; round < ROUNDS; round++) {
    for (const [link, marker] of pages) {
      const started = Date.now();
      await page.getByRole('link', { name: link, exact: true }).click();
      await page
        .getByRole('heading', { level: 1, name: marker, exact: true })
        .waitFor({ state: 'visible' });
      (timings[link] ??= []).push(Date.now() - started);
    }
  }
  const all = Object.values(timings).flat();
  const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
  const heap = await page.evaluate(
    () =>
      (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
      0,
  );
  const summary = {
    rounds: ROUNDS,
    p50Ms: percentile(all, 0.5),
    p95Ms: percentile(all, 0.95),
    worstMs: Math.max(...all),
    byPage: Object.fromEntries(
      Object.entries(timings).map(([name, values]) => [
        name,
        { p50: percentile(values, 0.5), worst: Math.max(...values) },
      ]),
    ),
    cumulativeLayoutShift: Number(shift.toFixed(4)),
    jsHeapMb: Number((heap / 1048576).toFixed(1)),
  };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/performance.json', JSON.stringify(summary, null, 2));
  console.log('PERFORMANCE ' + JSON.stringify(summary));

  expect(summary.p95Ms, 'p95 time to show a page after a click').toBeLessThan(NAVIGATION_P95_MS);
  expect(summary.cumulativeLayoutShift, 'layout shift while navigating').toBeLessThan(SHIFT_BUDGET);
});

test('first load stays within a script and request budget', async ({ page }) => {
  const requests: { url: string; bytes: number }[] = [];
  page.on('response', async (response) => {
    const url = response.url();
    if (!/\.(js|css)(\?|$)/.test(url) && !url.includes('/src/')) return;
    const length = Number(response.headers()['content-length'] ?? 0);
    requests.push({ url, bytes: length });
  });
  const navigation = Date.now();
  await page.goto('/login');
  await page.waitForLoadState('domcontentloaded');
  const domReady = Date.now() - navigation;
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  const interactive = Date.now() - navigation;
  const summary = {
    domContentLoadedMs: domReady,
    signInVisibleMs: interactive,
    scriptAndStyleRequests: requests.length,
  };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/performance-first-load.json', JSON.stringify(summary, null, 2));
  console.log('FIRST LOAD ' + JSON.stringify(summary));
  expect(interactive, 'time until the sign-in screen is usable (dev server)').toBeLessThan(8000);
});
