import { expect, test } from '@playwright/test';

test('public homepage explains the workflow without a project package bar', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Ask your company knowledge/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Final project package' })).toHaveCount(0);
  const walkthrough = page.getByRole('region', { name: 'Product walkthrough' });
  const next = walkthrough.getByRole('button', { name: 'Next' });
  await expect(walkthrough.getByRole('button', { name: 'Add' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await next.press('Enter');
  await expect(walkthrough.getByRole('button', { name: 'Ask' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await next.click();
  await expect(walkthrough.getByRole('button', { name: 'Answer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await next.click();
  await expect(walkthrough.locator('mark')).toHaveText(
    'set up two-factor authentication on their first day',
  );
  await walkthrough.getByRole('button', { name: 'Restart' }).click();
  await expect(walkthrough.getByRole('button', { name: 'Add' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await page.getByRole('button', { name: 'Evidence', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Source evidence' })).toBeVisible();
  await page.getByRole('button', { name: 'Teamwork', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Knowledge upkeep' })).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(page.getByRole('link', { name: 'Get started', exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await page.getByRole('link', { name: 'Get started', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'KnowledgeBridge home', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Ask your company knowledge/ })).toBeVisible();
});

test('public color choices remain coherent through sign-in and sign-out', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.login-page')).toHaveAttribute('data-public-mode', 'dark');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'dark');
  await page.evaluate(() => {
    history.pushState(null, '', '/account');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.locator('.home-page')).toHaveAttribute('data-public-mode', 'dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.reload();
  await expect(page.locator('.home-page')).toHaveAttribute('data-public-mode', 'light');
});

test('public walkthrough respects keyboard focus, reduced motion and forced colors', async ({
  page,
}) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Switch to dark theme' });
  await toggle.press('Enter');
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeFocused();
  // Blur is on by default in a new browser, so Dark is the blurred dark theme.
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blur-dark');
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Verify' }).press('Enter');
  await expect(page.locator('.walkthrough-scene')).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.walkthrough-stages button[aria-pressed=true]')).toHaveCSS(
    'outline-style',
    'solid',
  );
});

test('the composer has no pointer-tracking effect and knowledge rows highlight on hover', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const textbox = page.getByRole('textbox', { name: 'Your question', exact: true });
  await textbox.hover();
  // The old border beam that followed the pointer is gone; hovering the composer changes nothing.
  await expect(page.locator('.composer-border-beam')).toHaveCount(0);
  await expect(page.locator('.query-composer')).not.toHaveAttribute('data-tracking');
  await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
  const cell = page.locator('.knowledge-table--roster tbody > tr > td').first();
  const color = await cell.evaluate((node) => getComputedStyle(node).backgroundColor);
  await cell.hover();
  await expect(cell).not.toHaveCSS('background-color', color);
  await expect(cell).toHaveCSS('border-start-start-radius', '10px');
});

test('cards and buttons stay still on hover and press; only their colour responds', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/');
  const card = page.locator('.home-feature').first();
  await card.hover();
  await expect(card).toHaveCSS('transform', 'none');
  const signIn = page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true });
  const resting = await signIn.evaluate((node) => getComputedStyle(node).backgroundColor);
  await signIn.hover();
  await expect(signIn).toHaveCSS('transform', 'none');
  await expect(signIn).not.toHaveCSS('background-color', resting);
  await page.mouse.down();
  await expect(signIn).toHaveCSS('transform', 'none');
  await page.mouse.move(0, 0);
  await page.mouse.up();
  const workspace = page.getByRole('link', { name: 'Get started', exact: true });
  await workspace.hover();
  await expect(workspace).toHaveCSS('transform', 'none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(workspace).toHaveCSS('transition-duration', '0s');
});
