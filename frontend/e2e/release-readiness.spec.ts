import { expect, test } from '@playwright/test';

test('appearance and slash controls resize glyphs without resizing navigation targets', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const glyph = page.locator('.sidebar .nav-icon svg').first();
  await expect(glyph).toHaveCSS('width', '22px');
  const link = page.getByRole('link', { name: 'New Chat', exact: true });
  const target = await link.boundingBox();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  // Icon size is a stepper (16 to 28 px, 1 px a step).
  const size = page.getByRole('button', { name: /^Adjust Icon size,/, exact: true });
  await size.click();
  for (let step = 0; step < 6; step++)
    await page.getByRole('button', { name: 'Increase icon size', exact: true }).click();
  await expect(glyph).toHaveCSS('width', '28px');
  const resizedTarget = await link.boundingBox();
  expect(resizedTarget!.width).toBe(target!.width);
  expect(resizedTarget!.height).toBe(target!.height);
  await link.click();
  const draft = page.getByRole('textbox', { name: 'Your question', exact: true });
  await draft.fill('/iconsize');
  await draft.press('Enter');
  const slashSize = page.getByRole('button', { name: /^Adjust Icon size,/, exact: true });
  await expect(slashSize).toBeFocused();
  await slashSize.click();
  for (let step = 0; step < 10; step++)
    await page.getByRole('button', { name: 'Decrease icon size', exact: true }).click();
  await expect(glyph).toHaveCSS('width', '18px');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(draft).toHaveValue('');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(size).toHaveText('18 px');
  await page.getByRole('button', { name: 'Reset Layout & reading', exact: true }).click();
  await expect(glyph).toHaveCSS('width', '22px');
});

test('compact icons and sidebar hints preserve adjacent navigation', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // The composer's settings gear is drawn a little larger (26 px) by design; navigation icons use the 21 px default.
  await expect(page.locator('.query-composer .query-menu-trigger > svg').first()).toHaveCSS(
    'width',
    '26px',
  );
  await expect(page.locator('.sidebar .nav-icon svg').first()).toHaveCSS('width', '22px');
  const models = page.getByRole('link', { name: 'AI models', exact: true });
  await models.hover();
  const tip = page.getByRole('tooltip', { name: 'AI models' });
  await expect(tip).toBeVisible();
  const anchor = await models.boundingBox();
  const hint = await tip.boundingBox();
  expect(hint!.x).toBeGreaterThanOrEqual(anchor!.x + anchor!.width);
  await models.click();
  const card = page.locator('.managed-models > li').first();
  // Card actions sit behind one actions button; its icon keeps the 21 px default.
  await expect(
    card
      .getByRole('button', { name: /^Actions for / })
      .locator('svg')
      .first(),
  ).toHaveCSS('width', '22px');
  const toggle = card.getByRole('switch');
  const checked = await toggle.getAttribute('aria-checked');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', checked === 'true' ? 'false' : 'true');
  await expect(page.getByText('Model availability updated.', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Analytics', exact: true }).click();
  await expect(page.locator('#main-content h1')).toBeVisible();
});
