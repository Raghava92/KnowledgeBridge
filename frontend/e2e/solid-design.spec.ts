import { expect, test } from '@playwright/test';

test('Home, login and workspace pages use the same solid palettes', async ({ page }) => {
  // The solid (Blur off) themes: nothing on these pages may use a blur or filter effect.
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'false');
  });
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header).toHaveCSS('border-top-width', '0px');
  await expect(header).toHaveCSS('background-image', 'none');
  const preview = page.locator('.home-story');
  for (const mode of ['light', 'dark'] as const) {
    if ((await page.locator('html').getAttribute('data-color-mode')) !== mode) {
      await header
        .getByRole('button', { name: 'Switch to ' + mode + ' theme', exact: true })
        .click();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'microsoft-' + mode);
    await expect(preview).toHaveCSS('background-image', 'none');
    await expect(preview).toHaveCSS('backdrop-filter', 'none');
    await expect(page.locator('.home-feature').first()).toHaveCSS('backdrop-filter', 'none');
    const alpha = await preview.evaluate((node) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas color verification is unavailable.');
      context.fillStyle = getComputedStyle(node).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3];
    });
    expect(alpha).toBe(255);
  }
  await header.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.login-panel')).toHaveCSS('background-image', 'none');
  await expect(page.locator('.login-panel')).toHaveCSS('backdrop-filter', 'none');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
  for (const name of [
    'Collections',
    'Knowledge',
    'Notifications',
    'Plugins',
    'AI models',
    'Analytics',
    'Settings',
    'Account',
  ]) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.locator('#main-content h1')).toBeVisible();
    if (name === 'AI models') {
      const cards = page.locator('.managed-models > li');
      await expect(cards.first().getByRole('button', { name: /^Actions for / })).toBeVisible();
      await page.setViewportSize({ width: 390, height: 850 });
      expect(
        await page
          .locator('#main-content')
          .evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await page.setViewportSize({ width: 1280, height: 850 });
    }
    const effects = await page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((node) => {
          const style = getComputedStyle(node);
          return style.backdropFilter !== 'none' || style.filter !== 'none';
        })
        .map((node) => node.tagName + '.' + node.className),
    );
    expect(effects).toEqual([]);
    expect(
      await page.locator('#main-content').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  const dangerColor = await signOut.evaluate((node) => getComputedStyle(node).color);
  await signOut.hover();
  await expect(signOut).toHaveCSS('color', dangerColor);
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await expect(signOut).toHaveCSS('box-shadow', 'none');
});
