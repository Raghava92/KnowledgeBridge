import { expect, test } from '@playwright/test';

test('the follow-up composer keeps answers framed and Send in its corner in both Blur themes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('Why did Project Phoenix move to PostgreSQL?');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Answer citations' })).toBeVisible();
  const composer = page.locator('.query-composer');
  for (const mode of ['light', 'dark']) {
    const toggle = page.getByRole('button', { name: 'Switch to ' + mode + ' theme' });
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'blur-' + mode);
    await expect(page.locator('.answer-card')).toHaveCSS('border-top-width', '1px');
    // Nothing follows the pointer along the composer any more.
    await question.hover();
    await expect(composer.locator('.composer-border-beam')).toHaveCount(0);
  }
  await question.fill('First line\nSecond line\nThird line');
  const box = (await composer.boundingBox())!;
  const send = (await page
    .getByRole('button', { name: 'Submit question', exact: true })
    .boundingBox())!;
  expect(box.y + box.height - send.y - send.height).toBeLessThanOrEqual(20);
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await expect(composer).toHaveCSS('backdrop-filter', 'none');
});

test('utility and editing pages use bounded columns at desktop and mobile sizes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  expect((await page.locator('.settings-page').boundingBox())!.width).toBeGreaterThan(1000);
  await page.getByRole('button', { name: 'Preferences', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Default tone', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
  await page
    .getByRole('button', { name: /^Actions for / })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Edit knowledge', exact: true })).toBeVisible();
  for (const width of [1600, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await page.locator('.knowledge-entry-page').boundingBox())!.width).toBeLessThanOrEqual(
      1100,
    );
    expect(
      await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
});
