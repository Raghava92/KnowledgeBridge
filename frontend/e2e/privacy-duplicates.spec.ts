import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function signInDemo(page: Page, role: 'User' | 'Admin') {
  await page.goto('/login');
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
}

/** The demo keeps its session in memory, so a full page load signs out: move inside the app the way a link would. */
async function openInApp(page: Page, path: string) {
  await page.evaluate((target) => {
    window.history.pushState(null, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'the page must not scroll sideways').toBeLessThanOrEqual(0);
}

// Privacy and Duplicates are Knowledge tabs that appear only when their backend service is connected. The demo has no
// backend, so their old addresses land on Knowledge without those tabs, and nothing scrolls sideways at any width.
for (const width of [320, 390, 768, 1280]) {
  test(`admin opening Privacy or Duplicates in the demo lands on Knowledge without empty tabs (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signInDemo(page, 'Admin');
    for (const path of ['/privacy', '/knowledge/duplicates']) {
      await openInApp(page, path);
      await expect(page).toHaveURL(/\/knowledge\?tab=/);
      await expect(page.getByRole('heading', { level: 1, name: 'Knowledge' })).toBeVisible();
      await expect(page.getByRole('tab', { name: /^(Privacy|Duplicates)$/ })).toHaveCount(0);
      await expectNoSidewaysScroll(page);
    }
  });
}

test('a person who is not an admin is turned away from the admin pages', async ({ page }) => {
  await signInDemo(page, 'User');
  for (const path of ['/privacy', '/knowledge/duplicates']) {
    await openInApp(page, path);
    await expect(page.getByRole('heading', { name: 'This area requires an admin.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Privacy and data|Duplicates/ })).toHaveCount(0);
  }
});
