import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * Frame pacing of the heaviest interactions in the Blur Light theme (demo mode, no backend): opening and closing the
 * large dialogs, the side panel, and scrolling a long page. Each run samples requestAnimationFrame for a fixed window
 * and counts frames that miss a 60 Hz deadline. Results go to test-results/frame-budget.json for before/after comparison.
 */
const WINDOW_MS = 700;
const LATE_FRAME_MS = 25;

// Demo mode signs in without a backend; point this at a demo server when the default one talks to Spring.
test.use({
  baseURL: process.env.KB_DEMO_URL ?? process.env.KB_E2E_BASE_URL ?? 'http://127.0.0.1:5173',
  // Use the real GPU where available so blur cost resembles a desktop browser, not software rendering.
  launchOptions: {
    args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
  },
});

type Sample = { frames: number; late: number; worstMs: number; longTasksMs: number };

async function signIn(page: Page, theme: string, blur: boolean) {
  await page.addInitScript(
    ([themeId, useBlur]) => {
      localStorage.setItem('kb.theme', themeId as string);
      localStorage.setItem('kb.blur', String(useBlur));
    },
    [theme, blur] as const,
  );
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Collections', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

async function sample(page: Page, action: () => Promise<unknown>): Promise<Sample> {
  await page.evaluate((windowMs) => {
    const state = { stamps: [] as number[], longTasks: 0, done: false };
    (window as unknown as { __frames: typeof state }).__frames = state;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) state.longTasks += entry.duration;
    }).observe({ type: 'longtask' });
    const start = performance.now();
    const tick = (now: number) => {
      state.stamps.push(now);
      if (now - start < windowMs) requestAnimationFrame(tick);
      else state.done = true;
    };
    requestAnimationFrame(tick);
  }, WINDOW_MS);
  await action();
  await page.waitForFunction(
    () => (window as unknown as { __frames: { done: boolean } }).__frames.done,
  );
  return page.evaluate((lateMs) => {
    const { stamps, longTasks } = (
      window as unknown as { __frames: { stamps: number[]; longTasks: number } }
    ).__frames;
    const gaps = stamps.slice(1).map((value, index) => value - (stamps[index] ?? value));
    return {
      frames: stamps.length,
      late: gaps.filter((gap) => gap > lateMs).length,
      worstMs: Math.round(Math.max(0, ...gaps)),
      longTasksMs: Math.round(longTasks),
    };
  }, LATE_FRAME_MS);
}

test('large overlays and scrolling keep frame pacing in the blur theme', async ({ page }) => {
  // Frame pacing is only meaningful on a hardware GPU. Hosted CI runners have none and render the blur in software, so
  // there the count measures the runner, not the app. Run it on a developer machine: npx playwright test frame-budget.
  test.skip(Boolean(process.env.CI), 'Needs a hardware GPU; CI runners render in software.');
  test.setTimeout(120_000);
  await signIn(page, 'microsoft-light', process.env.KB_BLUR !== 'false');
  console.log(
    'GPU ' +
      (await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl?.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'none';
      })),
  );
  const results: Record<string, Sample> = {};
  const settle = () => page.waitForTimeout(400);
  // A fresh browser profile compiles GPU shaders on the very first overlay; a normal browser caches them on disk.
  // Open and close each dialog once so the samples measure the steady state a person sees.
  for (const openDialog of [
    () => page.keyboard.press('Control+Shift+K'),
    () => page.getByRole('button', { name: 'Query settings' }).click(),
    () => page.getByRole('button', { name: 'Add sources' }).click(),
  ]) {
    await openDialog();
    await settle();
    await page.keyboard.press('Escape');
    await settle();
  }

  results.searchOpen = await sample(page, () => page.keyboard.press('Control+Shift+K'));
  await settle();
  results.searchClose = await sample(page, () => page.keyboard.press('Escape'));
  await settle();

  results.querySettingsOpen = await sample(page, () =>
    page.getByRole('button', { name: 'Query settings' }).click(),
  );
  await settle();
  results.querySettingsClose = await sample(page, () => page.keyboard.press('Escape'));
  await settle();

  results.addSourcesOpen = await sample(page, () =>
    page.getByRole('button', { name: 'Add sources' }).click(),
  );
  await settle();
  results.addSourcesClose = await sample(page, () => page.keyboard.press('Escape'));
  await settle();

  await page.getByRole('link', { name: 'Plugins', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'Plugins' }).waitFor();
  await settle();
  await page.mouse.move(700, 500);
  results.pluginsScroll = await sample(page, async () => {
    for (let step = 0; step < 8; step++) {
      await page.mouse.wheel(0, 140);
      await page.waitForTimeout(40);
    }
  });

  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/frame-budget.json', JSON.stringify(results, null, 2));
  console.log('FRAMES ' + JSON.stringify(results));
  for (const [name, value] of Object.entries(results)) {
    expect(value.frames, name + ' produced frames').toBeGreaterThan(10);
    expect(value.late, name + ' frames that missed a 60 Hz deadline').toBeLessThanOrEqual(2);
  }
});
