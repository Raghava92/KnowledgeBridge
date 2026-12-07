import { expect, test } from '@playwright/test';

test('admin model toggles stay independent, stable and reflected in query selection', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.workspace')).toHaveAttribute('data-sidebar', 'icons');
  const models = page.getByRole('link', { name: 'AI models', exact: true });
  await models.hover();
  await expect(page.getByRole('tooltip', { name: 'AI models' })).toBeVisible();
  await models.click();
  const local = page.getByRole('switch', { name: 'Enable Local model', exact: true });
  const api = page.getByRole('switch', { name: 'Enable API model', exact: true });
  // Edit, Duplicate and Move to Trash live in each model's actions menu, named after the model.
  await page.getByRole('button', { name: 'Actions for API model', exact: true }).hover();
  await expect(page.getByRole('tooltip', { name: 'Actions for API model' })).toBeVisible();
  const order = await page.locator('.managed-models strong').allTextContents();
  await api.hover();
  await expect(api).toHaveCSS('transform', 'none');
  const apiBefore = (await api.boundingBox())!;
  await api.click();
  await expect(api).toHaveAttribute('aria-checked', 'false');
  await expect(local).toHaveAttribute('aria-checked', 'true');
  expect(await page.locator('.managed-models strong').allTextContents()).toEqual(order);
  expect(Math.abs((await api.boundingBox())!.y - apiBefore.y)).toBeLessThanOrEqual(1);
  await local.click();
  await expect(local).toHaveAttribute('aria-checked', 'false');
  await api.click();
  await expect(api).toHaveAttribute('aria-checked', 'true');
  await expect(local).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(
    page
      .getByRole('navigation', { name: 'Settings categories' })
      .getByRole('button', { name: 'AI models', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'New Chat', exact: true }).click();
  await page.getByRole('button', { name: 'Query settings', exact: true }).click();
  // The model list sits directly in Query settings; a disabled model is not offered.
  await expect(page.getByRole('menuitemradio', { name: /API model/ })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: /Local model/ })).toHaveCount(0);
});

test('Windows-style Settings categories stay reachable on desktop and mobile', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 600 });
    const nav = page.getByRole('navigation', { name: 'Settings categories' });
    const appearance = nav.getByRole('button', { name: 'Appearance', exact: true });
    await appearance.click();
    // The category tabs scroll with the page (not pinned) and are back in place at the top.
    const before = (await nav.boundingBox())!;
    await page.locator('#main-content').evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await page.locator('#main-content').evaluate((node) => {
      node.scrollTop = 0;
    });
    await expect.poll(async () => (await nav.boundingBox())!.y).toBe(before.y);
    await nav.getByRole('button', { name: 'Preferences', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Shortcuts', exact: true })).toBeVisible();
    // the tab strip scrolls sideways on a phone; the tab you chose stays in view and the first one is still reachable
    await expect(nav.getByRole('button', { name: 'Preferences', exact: true })).toBeInViewport();
    await appearance.scrollIntoViewIfNeeded();
    await expect(appearance).toBeInViewport();
    expect(
      await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
});
