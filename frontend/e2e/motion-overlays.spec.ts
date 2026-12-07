import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('kb.theme', 'microsoft-dark');
    localStorage.setItem('kb.blur', 'true');
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeVisible();
}

async function go(page: Page, path: string) {
  await page.evaluate((value) => {
    history.pushState(null, '', value);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

// Owner decision (Round E): dialogs rise 6 px as they fade in, and the sidebar panel slides 12 px; nothing scales,
// and every surface ends exactly in place. Moves larger than that, or any scaling, would be a regression.
test('large glass surfaces only make their small entrance move during rapid open and close', async ({
  page,
}) => {
  await signIn(page);
  for (const title of ['Add sources', 'Query settings', 'Open navigation panel']) {
    const trigger = page.getByRole('button', { name: title, exact: true });
    const selector =
      title === 'Open navigation panel' ? '#workspace-sidebar[data-peek]' : '.composer-panel[open]';
    for (let cycle = 0; cycle < 3; cycle++) {
      await trigger.click();
      const samples = await page.locator(selector).evaluate(async (element) => {
        const frames = [];
        const start = performance.now();
        while (performance.now() - start < 260) {
          await new Promise(requestAnimationFrame);
          const css = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          frames.push({ x: rect.x, y: rect.y, transform: css.transform, translate: css.translate });
        }
        return frames;
      });
      const sidebar = title === 'Open navigation panel';
      expect(
        Math.max(...samples.map((s) => s.x)) - Math.min(...samples.map((s) => s.x)),
      ).toBeLessThanOrEqual(sidebar ? 12.5 : 0.5);
      expect(
        Math.max(...samples.map((s) => s.y)) - Math.min(...samples.map((s) => s.y)),
      ).toBeLessThanOrEqual(sidebar ? 0.5 : 6.5);
      // Only translation: the scale stays 1 throughout, and the surface comes to rest untransformed.
      expect(
        samples.every((s) => s.transform === 'none' || /^matrix\(1, 0, 0, 1, /.test(s.transform)),
      ).toBe(true);
      expect(samples.at(-1)!.transform).toBe('none');
      await page.keyboard.press('Escape');
      await expect(page.locator(selector)).toBeHidden();
    }
  }
});

test('dialog dropdowns have an independent blur surface and keyboard dismissal', async ({
  page,
}, info) => {
  await signIn(page);
  await go(page, '/knowledge/new');
  const dialog = page.getByRole('dialog', { name: 'Add company knowledge' });
  await expect(dialog).toBeVisible();
  // The dialog itself is the glass surface (one element, so fill, edge and blur move together).
  await expect(dialog).toHaveCSS('backdrop-filter', /blur\(/);
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  // Closing finishes its fade and returns to the Knowledge list before the next page is opened.
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/knowledge$/);
  await go(page, '/models');
  await page.getByRole('button', { name: 'Add model', exact: true }).click();
  await page.getByRole('button', { name: /New model/ }).click();
  const model = page.getByRole('dialog', { name: 'Add model', exact: true });
  const provider = model.getByRole('combobox').first();
  await provider.click();
  const list = model.getByRole('listbox');
  // A menu inside the dialog cannot blur through the dialog's glass, so it is nearly solid instead of see-through.
  expect(
    await list.evaluate((el) =>
      Number(getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1),
    ),
  ).toBeGreaterThanOrEqual(0.9);
  await expect(list).toBeInViewport();
  await page.screenshot({ path: info.outputPath('nested-dropdown-blur.png') });
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(model).toBeVisible();
});

test('last plugin actions fit short screens with readable labelled targets', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await signIn(page);
  await go(page, '/plugins');
  const trigger = page.locator('.plugin-card .overflow-menu > button').last();
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const menu = page.locator('.action-hub[role="menu"]');
  await expect(menu).toBeVisible();
  // Measure the menu at rest: its 150 ms entrance grows it from 0.98 to full size.
  await menu.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  const bounds = await menu.boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(8);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(492);
  const items = menu.getByRole('menuitem');
  for (const item of await items.all()) {
    const rect = (await item.boundingBox())!;
    // Compact menus (owner decision): 32 px rows on a mouse, 40 px on touch; WCAG 2.2 AA asks for at least 24 px.
    expect(rect.height).toBeGreaterThanOrEqual(32);
    expect(await item.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    await expect(item.locator('svg')).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('plugin-actions-short-screen.png') });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await go(page, '/models');
  await expect(page.getByRole('heading', { name: 'AI models', exact: true })).toBeVisible();
  const models = page.getByRole('button', { name: /^Actions for / }).last();
  await expect(models).toBeVisible();
  await models.click();
  const actions = page.getByRole('menu').and(page.locator('.action-hub'));
  await expect(actions).toBeVisible();
  await expect.poll(() => actions.getByRole('menuitem').count()).toBeGreaterThan(2);
  const modelBounds = (await actions.boundingBox())!;
  expect(modelBounds.y).toBeGreaterThanOrEqual(8);
  expect(modelBounds.y + modelBounds.height).toBeLessThanOrEqual(492);
  await page.keyboard.press('End');
  await expect(actions.getByRole('menuitem').last()).toBeFocused();
  await expect(actions.getByRole('menuitem').last()).toBeInViewport();
});

test('knowledge selection dock stays compact at the bottom center after scrolling', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 650 });
  await signIn(page);
  await go(page, '/knowledge');
  await page
    .locator('.knowledge-table tbody tr[data-knowledge-id]')
    .first()
    .getByRole('checkbox')
    .check();
  const dock = page.getByRole('toolbar', { name: 'Actions for the selected knowledge' });
  const bounds = (await dock.boundingBox())!;
  expect(bounds.width).toBeLessThan(700);
  expect(Math.abs(bounds.x + bounds.width / 2 - 640)).toBeLessThan(2);
  expect(bounds.y).toBeGreaterThan(450);
  await expect(dock.getByText('Move to Trash', { exact: true })).toBeVisible();
  await page.locator('#main-content').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(dock).toBeInViewport();
  await page.screenshot({ path: info.outputPath('knowledge-selection-dock.png') });
  await page.setViewportSize({ width: 320, height: 580 });
  await expect(dock).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('Add sources has restrained hover feedback and reduced motion removes spatial effects', async ({
  page,
}) => {
  await signIn(page);
  const trigger = page.getByRole('button', { name: 'Add sources', exact: true });
  // Restrained: hovering changes the colour only, so nothing moves (with or without reduced motion).
  const resting = await trigger.evaluate((el) => getComputedStyle(el).backgroundColor);
  await trigger.hover();
  await expect(trigger).toHaveCSS('transform', 'none');
  await expect(trigger).not.toHaveCSS('background-color', resting);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(trigger).toHaveCSS('transform', 'none');
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Add sources' });
  expect(await panel.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});
