import { expect, test } from '@playwright/test';

test('Settings is centered and Guide export labels fit without wrapping', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Settings categories' })
    .getByRole('button', { name: 'Guide', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Guide', exact: true })).toBeVisible();
  const container = await page.locator('#main-content').boundingBox();
  const settings = await page.locator('.settings-page').boundingBox();
  if (!container || !settings) throw new Error('Settings layout is not visible.');
  expect(settings.width).toBeLessThanOrEqual(1060);
  expect(
    Math.abs(settings.x + settings.width / 2 - container.x - container.width / 2),
  ).toBeLessThan(3);
  await page.locator('summary[aria-label="Export formats"]').click();
  for (const format of ['MD', 'CSV', 'TXT', 'PDF', 'DOCX', 'JSON']) {
    const option = page.getByRole('button', { name: format, exact: true });
    await expect(option).toBeVisible();
    const label = option.locator('.select-option-label');
    expect(await label.evaluate((node) => getComputedStyle(node).whiteSpace)).toBe('nowrap');
    expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
});

test('settings content scrolls independently and account sign-out restores preferences', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Back to chat', exact: true })).toHaveCount(0);
  const categories = page.getByRole('navigation', { name: 'Settings categories' });
  const before = (await categories.boundingBox())!;
  const appearance = (await categories
    .getByRole('button', { name: 'Appearance', exact: true })
    .boundingBox())!;
  const shortcuts = (await categories
    .getByRole('button', { name: 'Preferences', exact: true })
    .boundingBox())!;
  // the categories are one row of tabs
  expect(shortcuts.x).toBeGreaterThan(appearance.x + appearance.width);
  expect(shortcuts.y).toBe(appearance.y);
  await expect(page.getByText('Demo workspace', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Your workspace', { exact: true })).toHaveCount(0);
  // The category tabs scroll away with the page (they are not pinned), and come back with it.
  await page.locator('#main-content').evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect.poll(async () => (await categories.boundingBox())!.y).toBeLessThan(before.y);
  await page.locator('#main-content').evaluate((node) => {
    node.scrollTop = 0;
  });
  await expect.poll(async () => (await categories.boundingBox())!.y).toBe(before.y);
  await page.getByRole('combobox', { name: 'Default theme', exact: true }).click();
  await page.getByRole('option', { name: 'Dark', exact: true }).click();
  await page.getByRole('combobox', { name: 'Font type', exact: true }).click();
  await page.getByRole('option', { name: 'Serif', exact: true }).click();
  await page.getByRole('combobox', { name: 'Font family', exact: true }).click();
  await page.getByRole('option', { name: 'Literata', exact: true }).click();
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(page.locator('.account-card').first()).toHaveCSS('border-top-width', '1px');
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await expect(signOut).toBeVisible();
  const signOutColor = await signOut.evaluate((node) => getComputedStyle(node).color);
  await signOut.hover();
  await expect(signOut).toHaveCSS('color', signOutColor);
  // Sign out is a filled (soft red) button, not bare text
  expect(await signOut.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(
    'rgba(0, 0, 0, 0)',
  );
  await signOut.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /Ask your company knowledge/ }),
  ).toBeVisible();
  await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'dark');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Font family', exact: true })).toHaveText(
    'Literata',
  );
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(categories.getByRole('button', { name: 'Appearance', exact: true })).toBeVisible();
    expect(
      await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
});

test('History search expands to the left and Clear history stays at the right', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  const toolbar = (await page.locator('.history-toolbar').boundingBox())!;
  const search = (await page.locator('.history-toolbar > .search-field').boundingBox())!;
  const clear = (await page
    .getByRole('button', { name: 'Clear history', exact: true })
    .boundingBox())!;
  expect(Math.abs(search.x - toolbar.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(clear.x + clear.width - toolbar.x - toolbar.width)).toBeLessThanOrEqual(1);
  expect(search.width).toBeGreaterThan(toolbar.width * 0.65);
});

test('slash selections are local and Help documents all commands', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/mode');
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Search', exact: true }).click();
  await expect(question).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Query settings', exact: true })).toContainText(
    'Search',
  );
  await expect(page.getByRole('heading', { name: 'Ranked sources', exact: true })).toHaveCount(0);
  await question.fill('/help');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Guide', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use slash commands', exact: true }).click();
  await page.getByRole('link', { name: 'See all slash commands', exact: true }).click();
  await expect(page.locator('.command-reference code')).toHaveCount(15);
  await expect(page.getByRole('link', { name: 'Analytics', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Knowledge', exact: true })).toHaveCount(0);
});
