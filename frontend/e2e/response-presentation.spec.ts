import { expect, test } from '@playwright/test';
import { chooseQueryMode } from './query-mode';

test('response columns, action cursors and composer halo remain bounded in both modes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  const composer = page.locator('.query-composer');
  // No halo: hovering or typing never changes the composer's ::before (in Blur that layer is its still glass surface).
  const halo = () =>
    composer.evaluate((node) => {
      const s = getComputedStyle(node, '::before');
      return [s.content, s.boxShadow, s.opacity, s.outlineStyle].join('|');
    });
  const resting = await halo();
  await question.hover();
  await expect(composer).not.toHaveAttribute('data-clicked');
  await expect.poll(halo).toBe(resting);
  await question.fill('Why did Project Phoenix move to PostgreSQL?');
  await expect(composer).toHaveAttribute('data-typing', 'true');
  await expect.poll(halo).toBe(resting);
  await question.press('Enter');
  await expect(page.getByRole('group', { name: 'KnowledgeBridge response' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'TLDR', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Ask a follow-up', exact: true })).toHaveCount(0);
  await expect(page.locator('.export-menu > summary')).toHaveCSS('cursor', 'pointer');
  await page.locator('.export-menu > summary').click();
  await expect(page.locator('.export-options')).toHaveCSS('border-top-width', '1px');
  await page.keyboard.press('Escape');
  await chooseQueryMode(page, 'Search');
  await question.fill('Project Phoenix');
  await question.press('Enter');
  await expect(page.getByRole('heading', { name: 'Ranked sources', exact: true })).toBeVisible();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    const feed = await page.locator('.conversation-feed').boundingBox();
    const main = await page.locator('main').boundingBox();
    if (!feed || !main) throw new Error('The reading column and main area must be visible.');
    expect(feed.width).toBeLessThanOrEqual(920);
    expect(Math.abs(feed.x + feed.width / 2 - main.x - main.width / 2)).toBeLessThanOrEqual(2);
    expect(
      await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    // answers sit in a bordered card with a solid fill; it exists in the mode that is showing
    for (const selector of ['.answer-card', '.answer-card .citation-card', '.search-answer-card']) {
      const card = page.locator(selector).first();
      if ((await card.count()) === 0) continue;
      await expect(card).toHaveCSS('border-top-width', '1px');
      await expect(card).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
  }
});
