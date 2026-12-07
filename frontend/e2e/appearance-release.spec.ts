import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeVisible();
}

async function go(page: Page, path: string) {
  await page.evaluate((value) => {
    history.pushState(null, '', value);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}
async function queryMode(page: Page, value: 'AI' | 'Search') {
  await page.getByRole('combobox', { name: 'Query mode' }).click();
  await page.getByRole('option', { name: value, exact: true }).click();
}
async function floatingSidebarBlur(page: Page, radius: string) {
  await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
  // The open panel carries its own glass (no separate skin layer).
  await expect(page.locator('#workspace-sidebar[data-peek]')).toHaveCSS(
    'backdrop-filter',
    'blur(' + radius + ')',
  );
  await page.getByRole('button', { name: 'Close navigation panel', exact: true }).click();
  await expect(page.locator('.sidebar')).not.toHaveAttribute('data-peek', '');
}

for (const color of ['light', 'dark'] as const) {
  for (const blur of [false, true]) {
    test(`Analytics range remains distinct in ${color}${blur ? ' Blur' : ''}`, async ({
      page,
    }, info) => {
      await page.addInitScript(
        ({ theme, glass }) => {
          localStorage.setItem('kb.theme', 'microsoft-' + theme);
          localStorage.setItem('kb.blur', String(glass));
        },
        { theme: color, glass: blur },
      );
      await signIn(page);
      await go(page, '/usage');
      // 1024 CSS pixels is the effective viewport of a 1280-pixel window at 125% zoom.
      for (const width of [1280, 1024, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const group = page.getByRole('group', { name: 'Analytics period' });
        const selected = group.getByRole('button', { name: '30d' });
        await selected.click();
        await expect(selected).toHaveAttribute('aria-pressed', 'true');
        await expect(group.getByRole('button', { name: '7d' })).toHaveAttribute(
          'aria-pressed',
          'false',
        );
        await expect(selected).toHaveCSS(
          'background-color',
          color === 'dark' ? 'rgb(179, 213, 228)' : 'rgb(38, 75, 83)',
        );
        await expect(group).toBeInViewport();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await group.screenshot({
          path: info.outputPath(`analytics-${color}-${blur}-${width}.png`),
        });
      }
    });
  }
}

test('the two Blur strengths apply independently and survive reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await signIn(page);
  await go(page, '/settings');
  const blur = page.getByRole('switch', { name: 'Blur effects' });
  await expect(blur).toBeChecked();
  await blur.click();
  await blur.click();
  const light = page.getByRole('button', { name: /^Adjust Light blur strength,/ });
  const dark = page.getByRole('button', { name: /^Adjust Dark blur strength,/ });
  const rail = page.locator('.sidebar');
  await expect(rail).toHaveCSS('backdrop-filter', 'none');
  const baselineFill = await rail.evaluate((node) => getComputedStyle(node).backgroundColor);
  await light.click();
  const decrease = page.getByRole('button', { name: 'Decrease light blur strength' });
  const increase = page.getByRole('button', { name: 'Increase light blur strength' });
  const [left, right] = await Promise.all([decrease.boundingBox(), increase.boundingBox()]);
  expect(left!.x).toBeLessThan(right!.x);
  expect(left!.y).toBe(right!.y);
  await light.press('Home');
  await expect(rail).not.toHaveCSS('background-color', baselineFill);
  await page.getByRole('button', { name: 'Increase light blur strength' }).click();
  await expect(light).toHaveText('5%');
  await floatingSidebarBlur(page, '0.8px');
  await dark.click();
  await expect(dark).toHaveText('100%');
  await dark.press('End');
  await expect(dark).toHaveText('175%');
  await floatingSidebarBlur(page, '0.8px');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await floatingSidebarBlur(page, '28px');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blur-dark');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(light).toHaveText('5%');
  await expect(dark).toHaveText('175%');
  const highFill = await rail.evaluate((node) => getComputedStyle(node).backgroundColor);
  await page.getByRole('button', { name: 'Reset dark blur strength' }).click();
  await expect(dark).toHaveText('100%');
  await expect(rail).not.toHaveCSS('background-color', highFill);
  await expect(light).toHaveText('5%');
  await page.getByRole('button', { name: 'Reset light blur strength' }).click();
  await expect(light).toHaveText('100%');
});

test('a citation opens a right-side source dialog and highlights source words', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await signIn(page);
  await page
    .getByRole('textbox', { name: 'Your question' })
    .fill('Why did Project Phoenix move to PostgreSQL?');
  await page.getByRole('button', { name: 'Submit question' }).click();
  const citations = page.getByRole('region', { name: 'Answer citations' });
  const opener = citations.getByRole('button', { name: /Project Phoenix/ }).first();
  await expect(citations.getByRole('button', { name: /expand all|collapse all/i })).toHaveCount(0);
  await opener.click();
  const passage = page.getByRole('dialog', { name: 'Source', exact: true });
  await expect(passage.getByRole('heading')).toBeFocused();
  await expect(passage.locator('mark')).toBeVisible();
  await expect(passage.getByRole('link', { name: 'Open full source' })).toHaveAttribute(
    'href',
    /^\/sources\//,
  );
  await expect(passage).toHaveCSS('position', 'fixed');
  await page.screenshot({ path: info.outputPath('citation-side-by-side.png') });
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(passage).toBeInViewport();
  await passage.getByRole('button', { name: 'Close dialog' }).click();
  await expect(passage).toBeHidden();
  await expect(opener).toBeFocused();
});

test('composer options use their switches and universal search has no blue outline', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.theme', 'microsoft-dark');
    localStorage.setItem('kb.blur', 'true');
  });
  await signIn(page);
  const trigger = page.getByRole('button', { name: 'Query settings' });
  await expect(trigger.locator('.sr-only')).toContainText('Balanced');
  await trigger.click();
  // Regex starts from the Settings default (on), so one click turns it off: the switch must flip either way.
  const option = page.getByRole('menuitemcheckbox', { name: /^Regex/ });
  const before = await option.getAttribute('aria-checked');
  await option.click();
  await expect(option).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
  await page.mouse.move(0, 0);
  await expect(option).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+k');
  const palette = page.getByRole('dialog', { name: 'Search everything' });
  await expect(palette.getByRole('searchbox')).toBeFocused();
  await expect(palette.getByRole('searchbox')).toHaveCSS('box-shadow', 'none');
});

test('knowledge selection has a centered floating toolbar and Add knowledge stays a dialog', async ({
  page,
}) => {
  await page.setViewportSize({ width: 980, height: 500 });
  await signIn(page);
  await go(page, '/knowledge');
  const row = page.locator('.knowledge-table tbody tr[data-knowledge-id]').first();
  const cell = row.getByRole('cell').first();
  await cell.hover();
  await expect(cell).toHaveCSS('border-start-start-radius', '10px');
  await row.getByRole('checkbox').check();
  const dock = page.getByRole('toolbar', { name: 'Actions for the selected knowledge' });
  await expect(dock).toBeVisible();
  const scroll = page.locator('#main-content');
  const dockBox = await dock.boundingBox();
  const scrollBox = await scroll.boundingBox();
  expect(dockBox!.y).toBeGreaterThan(scrollBox!.y);
  expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(500);
  expect(Math.abs(dockBox!.x + dockBox!.width / 2 - 490)).toBeLessThan(2);
  await scroll.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(dock).toBeInViewport();
  await dock.getByRole('button', { name: 'Clear selection' }).click();
  await expect(dock).toBeHidden();
  await page.getByRole('link', { name: 'Add knowledge' }).click();
  const editor = page.getByRole('dialog', { name: 'Add company knowledge' });
  await expect(editor.getByRole('button', { name: 'Upload knowledge' })).toBeVisible();
  await editor.getByRole('button', { name: 'Close dialog' }).click();
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL(/\/knowledge$/);
});

test('model creation and guide controls stay inside their view at narrow and desktop widths', async ({
  page,
}) => {
  await signIn(page);
  await go(page, '/models');
  await page.getByRole('button', { name: 'Add model', exact: true }).click();
  await page.getByRole('button', { name: /New model/ }).click();
  const model = page.getByRole('dialog', { name: 'Add model', exact: true });
  await expect(model.getByRole('textbox', { name: 'Display name' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(model).toBeHidden();
  await go(page, '/settings?section=guide');
  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 760 });
    const search = page.getByRole('searchbox', { name: 'Search settings' });
    const guide = page.getByRole('region', { name: 'Guide' });
    const exportButton = guide.getByText('Export', { exact: true }).first();
    await expect(search).toBeInViewport();
    await expect(exportButton).toBeInViewport();
    const a = (await search.boundingBox())!;
    const b = (await exportButton.boundingBox())!;
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    await exportButton.click();
    const options = guide.locator('.export-options');
    await expect(options).toBeInViewport();
    const bounds = (await options.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(options).toBeHidden();
    await guide.getByRole('combobox', { name: 'Guide topic' }).click();
    const input = guide
      .getByRole('searchbox', { name: 'Search guide topic' })
      .or(guide.getByRole('textbox', { name: 'Search guide topic' }));
    await expect(input).toHaveCSS('border-top-width', '0px');
    await expect(input).toHaveCSS('box-shadow', 'none');
    await page.keyboard.press('Escape');
  }
});

test('Universal Search reaches Settings, named Trash views and Add forms', async ({ page }) => {
  await signIn(page);
  const search = async (text: string) => {
    await page.keyboard.press('Control+Shift+k');
    const dialog = page.getByRole('dialog', { name: 'Search everything' });
    await dialog.getByRole('searchbox').fill(text);
    return dialog;
  };
  await (await search('blur')).getByRole('option', { name: /Light blur strength/ }).click();
  await expect(page.getByRole('button', { name: /^Adjust Light blur strength,/ })).toBeFocused();
  await (await search('notebook trash')).getByRole('option', { name: /Notebook Trash/ }).click();
  await expect(page.getByRole('button', { name: 'Back to Notebook' })).toBeVisible();
  await (
    await search('add knowledge')
  )
    .getByRole('option', { name: /^Add knowledge Knowledge$/ })
    .click();
  const knowledge = page.getByRole('dialog', { name: 'Add company knowledge' });
  await expect(knowledge.getByRole('textbox', { name: 'Or write a note' })).toBeInViewport();
  await expect(knowledge.getByRole('button', { name: 'Cancel', exact: true })).toBeInViewport();
  await knowledge
    .getByRole('textbox', { name: 'Or write a note' })
    .fill('Keep this draft during resize');
  const width = (await knowledge.boundingBox())!.width;
  await knowledge.getByRole('button', { name: 'Maximize' }).click();
  await expect.poll(async () => (await knowledge.boundingBox())!.width).toBeGreaterThan(width);
  await knowledge.getByRole('button', { name: 'Minimize' }).click();
  await expect(knowledge.getByRole('textbox', { name: 'Or write a note' })).toHaveValue(
    'Keep this draft during resize',
  );
  await knowledge.getByRole('button', { name: 'Maximize' }).click();
  await knowledge.getByRole('button', { name: 'Close dialog' }).click();
  await (
    await search('add knowledge')
  )
    .getByRole('option', { name: /^Add knowledge Knowledge$/ })
    .click();
  await expect(knowledge.getByRole('button', { name: 'Minimize' })).toBeVisible();
  await knowledge.getByRole('button', { name: 'Minimize' }).click();
  await knowledge.getByRole('button', { name: 'Close dialog' }).click();
  await (await search('add model')).getByRole('option', { name: /^Add model AI models$/ }).click();
  await page.getByRole('button', { name: /New model/ }).click();
  const model = page.getByRole('dialog', { name: 'Add model' });
  await expect(model.getByRole('button', { name: 'Save model' })).toBeInViewport();
  await model.getByRole('button', { name: 'Maximize' }).click();
  await expect(model.getByRole('button', { name: 'Minimize' })).toBeVisible();
  await model.getByRole('textbox', { name: 'Display name' }).fill('New catalog fixture');
  await model.getByRole('textbox', { name: 'Model ID', exact: true }).fill('fixture/example-model');
  await model
    .getByRole('textbox', { name: 'Service base URL' })
    .fill('https://models.example.invalid/v1');
  await model.getByLabel(/^API key/).fill('demo-placeholder');
  await model.getByRole('button', { name: 'Save model' }).click();
  await expect(model).toBeHidden();
  await (await search('model trash')).getByRole('option', { name: /Model Trash/ }).click();
  await expect(page.getByRole('button', { name: 'Back to models' })).toBeVisible();
  await go(page, '/');
  await page.getByRole('button', { name: 'Query settings' }).click();
  await expect(page.getByRole('menuitemradio', { name: /New catalog fixture/ })).toBeVisible();
});

test('composer keeps the draft when opening sources and lists models inline', async ({ page }) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question' });
  await question.fill('Draft before picking a source.');
  const add = page.getByRole('button', { name: 'Add sources' });
  const settings = page.getByRole('button', { name: 'Query settings' });
  const addPosition = (await add.boundingBox())!.x;
  expect((await settings.boundingBox())!.x).toBeGreaterThan(addPosition);
  await add.click();
  const filter = page.getByRole('searchbox', { name: 'Find sources' });
  await expect(filter).toBeFocused();
  await expect(question).toHaveValue('Draft before picking a source.');
  await filter.press('Escape');
  await expect(add).toBeFocused();
  await settings.click();
  const models = page.getByRole('group', { name: 'Models', exact: true });
  await expect(models.getByRole('menuitemradio', { name: /Local model/ })).toBeVisible();
  await queryMode(page, 'Search');
  await expect(models.getByRole('menuitemradio', { name: /Local model/ })).toHaveCount(0);
  await queryMode(page, 'AI');
  await expect(models.getByRole('menuitemradio', { name: /Local model/ })).toBeVisible();
});

test('queries and sources navigate horizontally and the mode tooltip stays quiet on focus', async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Query settings' }).press('ArrowDown');
  const mode = page.getByRole('combobox', { name: 'Query mode' });
  const search = page.getByRole('searchbox', { name: 'Search query settings' });
  await expect(search).toBeFocused();
  await search.fill('Detailed');
  await expect(page.getByRole('menuitemradio', { name: 'Detailed' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'Balanced' })).toHaveCount(0);
  await search.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Query settings' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Query settings' }).click();
  await search.press('ArrowDown');
  await expect(mode).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await mode.press('ArrowRight');
  const tone = page.getByRole('menuitemradio', { name: 'Balanced' });
  await expect(tone).toBeFocused();
  await tone.press('ArrowRight');
  await expect(page.getByRole('menuitemcheckbox', { name: /Deep thinking/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Query settings' })).toBeFocused();
  await page.getByRole('button', { name: 'Add sources' }).click();
  const filter = page.getByRole('searchbox', { name: 'Find sources' });
  const sources = page.getByRole('listbox', { name: 'Folders and plugins to search' });
  await expect(sources.getByRole('option').first()).toBeVisible();
  await expect(sources.locator('section').last()).toHaveCSS('border-inline-start-width', '0px');
  await expect(sources.locator('strong').first()).toHaveCSS('white-space', 'normal');
  const first = await sources.locator('[aria-selected=true]').textContent();
  await filter.press('ArrowRight');
  await expect(sources.locator('[aria-selected=true]')).not.toHaveText(first ?? '');
  await filter.press('ArrowLeft');
  await expect(sources.locator('[aria-selected=true]')).toHaveText(first ?? '');
  await expect(sources.locator('kbd')).toHaveCount(0);
});

test('Light Blur and Phosphor icons are the defaults and a saved icon choice persists', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await signIn(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blur-light');
  await go(page, '/settings');
  const nav = page.getByRole('button', { name: 'Search everything' }).locator('svg').first();
  const select = page.getByRole('combobox', { name: 'Icon set' });
  // Phosphor has been the default icon set since 2026-11-25; Fluent is the other choice.
  await expect(select).toHaveText('Phosphor');
  await expect(nav).toHaveAttribute('viewBox', '0 0 256 256');
  await select.click();
  await page.getByRole('option', { name: 'Fluent' }).click();
  await expect(nav).not.toHaveAttribute('viewBox', '0 0 256 256');
  await page.reload();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(select).toHaveText('Fluent');
});

test('report filters and the status legend have room in Collections', async ({ page }) => {
  await signIn(page);
  await go(page, '/collections?tab=reports');
  for (const width of [1120, 390]) {
    await page.setViewportSize({ width, height: 770 });
    const list = page.locator('.chat-reports');
    const search = list.getByRole('searchbox', { name: 'Find reports by user' });
    const status = list.getByRole('combobox', { name: 'Chat report status' });
    await expect(status).toBeVisible();
    await expect(list.locator('.analytics-legend > span')).toHaveCount(5);
    const a = (await search.boundingBox())!;
    const b = (await status.boundingBox())!;
    expect(a.x + a.width <= b.x || a.y + a.height <= b.y).toBe(true);
  }
});

test('the public walkthrough can show search results and open their evidence', async ({ page }) => {
  await page.goto('/');
  const hero = page.getByRole('region', { name: 'Product walkthrough' });
  await expect(hero).toBeVisible();
  await hero.getByRole('button', { name: 'Ask', exact: true }).click();
  await hero.getByRole('button', { name: 'Search results', exact: true }).click();
  await hero.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(hero).toContainText('Find a matching passage');
  await hero.getByRole('button', { name: 'Read the cited passage' }).click();
  await expect(hero.locator('mark')).toContainText('two-factor authentication');
});

test('Do not disturb leaves due reminders unread in the notification feed', async ({ page }) => {
  await signIn(page);
  const quiet = page.getByRole('button', { name: 'Do not disturb' });
  await quiet.click();
  await expect(quiet).toHaveAttribute('aria-pressed', 'true');
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('/rem "Quiet release reminder" 4 sec');
  await question.press('Enter');
  await go(page, '/notifications');
  const search = page.getByRole('searchbox', { name: 'Search notifications' });
  await search.fill('Quiet release reminder');
  await expect(page.getByText('Quiet release reminder', { exact: true })).toBeVisible({
    timeout: 16_000,
  });
  await expect(page.getByRole('region', { name: 'New notifications' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeEnabled();
  await quiet.click();
  await expect(quiet).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('region', { name: 'New notifications' })).toHaveCount(0);
});

test('source and query columns scroll independently and fade out on backdrop click', async ({
  page,
}) => {
  // Overlays close by fading out while still open (data-state="closing"), then leave the page.
  await page.setViewportSize({ width: 420, height: 660 });
  await signIn(page);
  for (const [title, selector] of [
    ['Add sources', '.scope-picks > section'],
    ['Query settings', '.query-settings-group'],
  ] as const) {
    await page.getByRole('button', { name: title, exact: true }).click();
    const panel = page.getByRole('dialog', { name: title, exact: true });
    await expect(panel).toHaveCSS('animation-name', 'none');
    const columns = panel.locator(selector);
    await expect(columns).toHaveCount(3);
    const scroll = title === 'Add sources' ? columns.last() : columns.nth(1);
    // Thin overlay scrollbar: it never takes more than 10 px from the column.
    expect(
      await scroll.evaluate(
        (element) => (element as HTMLElement).offsetWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(10);
    await scroll.hover();
    await page.mouse.wheel(0, 190);
    await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => columns.first().evaluate((element) => element.scrollTop)).toBe(0);
    await page.mouse.click(4, 4);
    await expect(panel).toHaveAttribute('data-state', 'closing');
    await expect(panel).toBeHidden();
  }
});

test('expanded sidebar retains equal gutters across the zoom breakpoint and fades closed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1150, height: 760 });
  await signIn(page);
  await page.getByRole('button', { name: 'Open navigation panel' }).click();
  const panel = page.locator('#workspace-sidebar');
  await expect(panel).toHaveCSS('transform', 'none');
  await expect(panel.locator(':scope > .panel-content-motion')).toHaveCSS('animation-name', 'none');
  for (const width of [1150, 780, 410]) {
    await page.setViewportSize({ width, height: 690 });
    await expect(panel).toHaveAttribute('data-mode', 'expanded');
    await expect
      .poll(() =>
        panel.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return Math.round(Math.abs(rect.top - (window.innerHeight - rect.bottom)));
        }),
      )
      .toBe(0);
  }
  // The panel closes at once (no exit animation), and on a phone the rail leaves with it.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

for (const theme of ['light', 'dark'] as const) {
  test(`composer send glow in ${theme} Blur`, async ({ page }) => {
    await page.addInitScript((savedTheme: string) => {
      localStorage.setItem('kb.theme', savedTheme);
      localStorage.setItem('kb.blur', 'true');
    }, `microsoft-${theme}`);
    await signIn(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', `blur-${theme}`);
    const input = page.getByRole('textbox', { name: 'Your question' });
    const sendGlow = page.locator('.composer-send-glow');
    const animations = (element: HTMLElement) => element.getAnimations().length;
    // The old border beam that followed the pointer is gone; the composer stays still under the pointer.
    await input.hover({ position: { x: 30, y: 10 } });
    await expect(page.locator('.composer-border-beam')).toHaveCount(0);
    await page.mouse.move(3, 3);
    await expect(page.getByRole('button', { name: 'Query settings', exact: true })).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    // Sending pulses the glow behind the Send button once.
    await input.fill('Why did Project Phoenix move to PostgreSQL?');
    await input.press('Enter');
    await expect.poll(() => sendGlow.evaluate(animations)).toBeGreaterThan(0);
    await expect(page.getByRole('region', { name: 'Answer citations' }).first()).toBeVisible();
    await input.fill('Where is the new hire guide?');
    await page.getByRole('button', { name: 'Submit question' }).click();
    await expect.poll(() => sendGlow.evaluate(animations)).toBeGreaterThan(0);
  });
}

test('dark glass reaches Deep thinking and the model editor has no second canvas', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'true');
    localStorage.setItem('kb.theme', 'microsoft-dark');
    const input = { question: 'What did the review find?', mode: 'synthesis', tone: 'balanced' };
    sessionStorage.setItem(
      'knowledgebridge.chats.v1.demo-admin',
      JSON.stringify([
        {
          id: 'dark-spring-sample',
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
                thinking: ['Searched the company knowledge.', 'Checked the passages.'],
              },
            },
          ],
        },
      ]),
    );
  });
  await signIn(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'blur-dark');
  await expect(page.locator('.blur-scene')).toHaveCSS('background-color', 'rgb(11, 17, 18)');
  const glass = page.locator('.query-composer');
  const material = await glass.evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    return [style.backgroundColor, style.backdropFilter];
  });
  expect(material[0]).toMatch(/\/ 0\./);
  expect(material[1]).toContain('blur(');
  await go(page, '/?chat=dark-spring-sample');
  await page.getByRole('button', { name: /^Thought through 2 steps/ }).click();
  const thinking = page.getByRole('dialog', { name: 'Thinking steps' });
  await expect(thinking).toHaveCSS('transform', 'none');
  await expect(thinking.locator(':scope > .panel-content-motion')).toHaveCSS(
    'animation-name',
    'none',
  );
  await thinking.getByRole('button', { name: 'Close thinking' }).click();
  await expect(thinking).toHaveAttribute('data-state', 'closing');
  await expect(thinking).toBeHidden();
  await go(page, '/models');
  await page.getByRole('button', { name: 'Add model', exact: true }).click();
  await page.getByRole('button', { name: /New model/ }).click();
  const model = page.getByRole('dialog', { name: 'Add model', exact: true });
  const tint = await model.evaluate((el) =>
    getComputedStyle(el).getPropertyValue('--dialog-glass-fill').trim(),
  );
  // Owner request 2026-12-05: the chosen-model editor read too dark, so its glass is lifted (blur-themes.css).
  // Custom properties keep their source spelling, so 0.58 and .58 (minified) are the same value.
  expect(tint.replace(/\/ 0\./, '/ .')).toBe('rgb(44 63 66 / .58)');
  await expect(model.locator('.model-editor')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(model.locator('.model-editor-fields')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await expect(model.locator('.model-editor-fields')).toHaveCSS('padding-inline-start', '8px');
});

test('tag suggestions fit short viewports and Query settings keeps the full Search label', async ({
  page,
}) => {
  await signIn(page);
  const question = page.getByRole('textbox', { name: 'Your question' });
  for (const [width, height] of [
    [1280, 680],
    [900, 480],
    [390, 580],
  ] as const) {
    await page.setViewportSize({ width, height });
    // Typing @ at the start of a word opens the Add sources panel; the @ itself is not kept.
    await question.fill('');
    await question.pressSequentially('@');
    const picker = page.getByRole('dialog', { name: 'Add sources' });
    await expect(picker).toBeVisible();
    await expect
      .poll(() =>
        picker.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return bounds.top >= 0 && bounds.bottom <= window.innerHeight && bounds.height > 30;
        }),
      )
      .toBe(true);
    await expect(question).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await question.fill('');
    const querySettings = page.getByRole('button', { name: 'Query settings', exact: true });
    // The gear is a ghost button: no fill at rest, a soft fill on hover.
    await page.mouse.move(3, 3);
    await expect(querySettings).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await querySettings.hover();
    await expect(querySettings).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await querySettings.click();
    await expect(page.locator('.query-menu-trigger')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    const mode = page.getByRole('combobox', { name: 'Query mode' });
    await queryMode(page, 'Search');
    await expect(mode.getByText('Search', { exact: true })).toBeInViewport();
    await expect
      .poll(() => mode.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    await expect(mode).toHaveAttribute('aria-expanded', 'false');
    await queryMode(page, 'AI');
    await page.keyboard.press('Escape');
    await expect(mode).toBeHidden();
  }
});

test('Universal Search dismisses outside, and shared action docks keep a single labelled row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1150, height: 700 });
  await signIn(page);
  await page.getByRole('button', { name: 'Search everything', exact: true }).click();
  const search = page.getByRole('dialog', { name: 'Search everything' });
  await expect(search).toBeVisible();
  await search.getByRole('searchbox').click();
  await expect(search).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(search).toBeHidden();
  const bell = page.getByRole('button', { name: 'Do not disturb' });
  expect(await bell.evaluate((el) => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/);
  await bell.click();
  await expect(bell).toHaveAttribute('aria-pressed', 'true');
  await go(page, '/models');
  // Actions menus are one compact vertical list (owner decision, Round E): one labelled row per action.
  await page
    .getByRole('button', { name: /^Actions for / })
    .first()
    .click();
  const dock = page.getByRole('menu', { name: /^Actions for / });
  await expect(dock).toBeVisible();
  await expect(dock).toHaveAttribute('aria-orientation', 'vertical');
  const items = dock.getByRole('menuitem');
  expect(await items.count()).toBeGreaterThan(1);
  const layout = await items.evaluateAll((nodes) =>
    nodes.map(
      (node) =>
        [
          Math.round(node.getBoundingClientRect().top),
          Math.round(node.getBoundingClientRect().left),
          node.textContent?.trim(),
          node.getAttribute('title'),
        ] as const,
    ),
  );
  expect(new Set(layout.map(([top]) => top)).size).toBe(layout.length);
  expect(new Set(layout.map(([, left]) => left)).size).toBe(1);
  expect(layout.every(([, , label, title]) => Boolean(label) && title === null)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dock).toBeHidden();
});
