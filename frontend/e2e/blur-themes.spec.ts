import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeVisible();
}

async function goTo(page: Page, path: string) {
  await page.evaluate((value) => {
    window.history.pushState(null, '', value);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

test('blur persists through home, refresh and sign-in independently of Light and Dark', async ({
  page,
}, info) => {
  await signIn(page);
  await goTo(page, '/settings');
  const chooser = page.getByRole('combobox', { name: 'Appearance', exact: true });
  await chooser.click();
  await expect(page.getByRole('listbox', { name: 'Appearance' }).getByRole('option')).toHaveText([
    'Light',
    'Dark',
  ]);
  await chooser.press('Escape');
  // Blur starts on in a new browser; make sure it is on before following it through sign-out and refresh.
  const blurSwitch = page.getByRole('switch', { name: 'Blur effects' });
  if ((await blurSwitch.getAttribute('aria-checked')) !== 'true') await blurSwitch.click();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'blur-light');
  const toggle = page.getByRole('button', { name: 'Switch to dark theme' });
  await toggle.press('Enter');
  await expect(root).toHaveAttribute('data-theme', 'blur-dark');
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);

  await goTo(page, '/account');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.goto('/home');
  const home = page.locator('.home-page');
  await expect(home).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const scene = page.locator('.blur-scene');
  await expect(scene).toHaveCSS('background-image', /radial-gradient/);
  const darkScene = await scene.evaluate((node) => getComputedStyle(node).backgroundImage);
  await page.screenshot({ path: info.outputPath('blur-dark-home.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(scene).not.toHaveCSS('background-image', darkScene);
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'blur-light');
  await signIn(page);
  await expect(root).toHaveAttribute('data-theme', 'blur-light');
  await goTo(page, '/settings');
  const blur = page.getByRole('switch', { name: 'Blur effects' });
  await expect(blur).toHaveAttribute('aria-checked', 'true');
  await blur.click();
  await expect(root).toHaveAttribute('data-theme', 'microsoft-light');
  await page.goto('/home');
  await expect(page.locator('.blur-scene')).toBeHidden();
});

test('chat settings keep all controls within narrow and low viewports', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
    localStorage.setItem('kb.theme', 'microsoft-dark');
  });
  await signIn(page);
  const settings = page.locator('.query-composer').getByRole('button', { name: 'Query settings' });
  await expect(page.getByRole('button', { name: 'Query settings' })).toHaveCount(1);
  const panel = page.locator('.query-settings-dialog');
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1024, height: 380 },
    { width: 390, height: 520 },
  ]) {
    await page.setViewportSize(viewport);
    await settings.click();
    const menu = page.getByRole('menu', { name: 'Query settings' });
    await expect(menu.getByRole('group', { name: 'Models', exact: true })).toBeVisible();
    await expect(menu.getByRole('group', { name: 'Response tone' })).toBeVisible();
    const options = menu.getByRole('group', { name: 'Search options' });
    await expect(options.getByRole('menuitemcheckbox')).toHaveCount(3);
    // An off switch is a quiet neutral track (never the green "on" colour) with a white thumb.
    await expect(options.locator('.search-options-switch').first()).not.toHaveCSS(
      'background-color',
      'rgb(34, 197, 94)',
    );
    await expect(options.locator('.search-options-switch > span').first()).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(panel).toBeInViewport({ ratio: 0.98 });
    await expect(panel).toHaveCSS('backdrop-filter', /^blur\(/);
    if (viewport.width === 1280)
      await page.screenshot({
        path: info.outputPath('unified-chat-settings.png'),
        animations: 'disabled',
      });
    await page.keyboard.press('Escape');
    await expect(settings).toBeFocused();
  }
  await page.setViewportSize({ width: 1024, height: 330 });
  const sidebar = page.locator('.sidebar');
  const nav = sidebar.locator('.navigation');
  const footer = sidebar.locator('.sidebar-footer');
  expect((await nav.boundingBox())!.y + (await nav.boundingBox())!.height).toBeLessThanOrEqual(
    (await footer.boundingBox())!.y,
  );
  await nav.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect.poll(() => nav.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);

  await settings.click();
  await page.getByRole('menuitemradio', { name: 'Professional', exact: true }).click();
  await expect(settings).toHaveText(/Professional/);
  await settings.click();
  // Regex starts from the Settings default (on); turn it off first if so, then on, so the on look is what is checked.
  const regex = page.getByRole('menuitemcheckbox', { name: /^Regex/ });
  if ((await regex.getAttribute('aria-checked')) === 'true') await regex.click();
  await regex.click();
  await expect(page.getByRole('menuitemcheckbox', { name: /^Regex/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  // An on switch is the shared green.
  await expect(
    page
      .getByRole('menuitemcheckbox', { name: /^Regex/ })
      .locator('.search-options-switch'),
  ).toHaveCSS('background-color', 'rgb(34, 197, 94)');
  await page.getByRole('combobox', { name: 'Query mode' }).click();
  await page.getByRole('option', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /^Deep thinking/ })).toBeDisabled();
  await expect(
    page.getByRole('menuitemradio', { name: 'Professional', exact: true }),
  ).toBeDisabled();
});

test('glass diffuses the content under menus and keeps Knowledge selections and Actions distinct', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
  });
  await signIn(page);
  await goTo(page, '/knowledge');
  const row = page.locator('.knowledge-table tbody tr[data-knowledge-id]').first();
  const checkbox = row.getByRole('checkbox');
  const plain = await row
    .getByRole('cell')
    .first()
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  await checkbox.check();
  await page.mouse.move(5, 400);
  // A selected row is filled with the shared selection colour, not left plain.
  await expect(row.getByRole('cell').first()).not.toHaveCSS('background-color', plain);
  await expect(row.getByRole('cell').first()).toHaveCSS('border-start-start-radius', '10px');
  await expect(row.getByRole('cell').last()).toHaveCSS('border-start-end-radius', '10px');
  const actions = row.getByRole('button', { name: /^Actions for / });
  await actions.click();
  const popup = page.getByRole('menu', { name: /^Actions for / });
  const edit = popup.getByRole('menuitem', { name: 'Edit', exact: true });
  await edit.hover();
  await expect(edit.locator('.action-hub-icon')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(edit).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(popup).toHaveCSS('backdrop-filter', /^blur\(/);
  await page.screenshot({
    path: info.outputPath('light-selection-and-actions.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(row.getByRole('cell').first()).not.toHaveCSS('background-color', plain);
  await goTo(page, '/settings');
  const font = page.getByRole('combobox', { name: 'Font type' });
  await font.click();
  const list = page.getByRole('listbox', { name: 'Font type' });
  await expect(list).toHaveCSS('backdrop-filter', /^blur\(/);
  await expect(page.locator('.appearance-grid .settings-card').first()).toHaveCSS(
    'backdrop-filter',
    'none',
  );
  await page.screenshot({
    path: info.outputPath('dark-settings-dropdown.png'),
    animations: 'disabled',
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await expect(list).toHaveCSS('backdrop-filter', 'none');
  await expect(list).toHaveCSS(
    'background-color',
    /^(rgb\([^)]*\)|color\(srgb [\d.]+ [\d.]+ [\d.]+\))$/,
  );
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'forced-colors', value: 'active' }],
  });
  await expect(list).toHaveCSS('backdrop-filter', 'none');
});

test('thinking opens on the heading with a clear timeline and soft dark cards', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
    localStorage.setItem('kb.theme', 'microsoft-dark');
    const input = { question: 'What did the review find?', mode: 'synthesis', tone: 'balanced' };
    sessionStorage.setItem(
      'knowledgebridge.chats.v1.demo-admin',
      JSON.stringify([
        {
          id: 'thinking-sample',
          draft: { ...input, question: '' },
          submitted: null,
          historyId: null,
          demo: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          turns: [
            {
              id: 'sample-turn',
              input,
              response: {
                kind: 'gap',
                message: 'More evidence is needed.',
                sources: [],
                thinking: [
                  'Searched the company knowledge.',
                  'Checked the passages for supporting evidence.',
                  'Found no supporting passage.',
                ],
              },
            },
          ],
        },
      ]),
    );
  });
  await signIn(page);
  await goTo(page, '/?chat=thinking-sample');
  const opener = page.getByRole('button', { name: /^Thought through 3 steps/ });
  for (const dark of [true, false]) {
    if (!dark) await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Thinking steps' });
    await expect(dialog.getByRole('heading')).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Close thinking' })).not.toHaveAttribute(
      'title',
    );
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    // Steps use the theme's own text colour.
    const ink = await page.evaluate(() => {
      const p = document.createElement('span');
      p.style.color = 'var(--text-primary)';
      document.body.append(p);
      const c = getComputedStyle(p).color;
      p.remove();
      return c;
    });
    await expect(dialog.locator('li').first()).toHaveCSS('color', ink);
    expect(
      await dialog
        .locator('li')
        .first()
        .evaluate((node) => getComputedStyle(node, '::after').borderInlineStartStyle),
    ).toBe('solid');
    await page.screenshot({
      path: info.outputPath(dark ? 'dark-thinking.png' : 'light-thinking.png'),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  }
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await goTo(page, '/plugins');
  const plugin = page.locator('.plugin-card').first();
  await expect(plugin).toHaveCSS('box-shadow', 'none');
  // Dark glass cards: a faint translucent fill (alpha under 0.2), never a solid block.
  expect(
    await plugin.evaluate((node) =>
      Number(getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1),
    ),
  ).toBeLessThan(0.2);
  await goTo(page, '/models');
  await expect(page.locator('.managed-models > li').first()).toHaveCSS('box-shadow', 'none');
  // Dark glass cards: a faint translucent fill (alpha under 0.2), never a solid block.
  expect(
    await page
      .locator('.managed-models > li')
      .first()
      .evaluate((node) =>
        Number(getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.[3] ?? 1),
      ),
  ).toBeLessThan(0.2);
});

test('the Blur Light note table picker uses a visible cool hover preview', async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
    localStorage.setItem('kb.theme', 'microsoft-light');
  });
  await signIn(page);
  await goTo(page, '/collections?tab=notebook');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByRole('textbox', { name: 'Note' }).click();
  await page.getByRole('button', { name: 'Table (choose its size)' }).click();
  const picker = page.getByRole('dialog', { name: 'Insert a table' });
  const cell = picker.getByRole('button', { name: '4 rows by 2 columns' });
  const resting = await cell.evaluate((node) => getComputedStyle(node).backgroundColor);
  await cell.hover();
  // Hovering previews the size with a visible fill.
  await expect(cell).not.toHaveCSS('background-color', resting);
  await expect(picker).toHaveCSS('backdrop-filter', /^blur\(/);
  await page.screenshot({
    path: info.outputPath('light-table-picker.png'),
    animations: 'disabled',
  });
});
