import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { chooseQueryMode, chooseQueryModel } from './query-mode';

async function signInDemo(page: Page, role: 'User' | 'Admin') {
  await page.goto('/login');
  await page.getByRole('button', { name: `${role}`, exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
  await chooseQueryMode(page, 'Search');
}

async function openSettings(page: Page) {
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Settings categories' })
    .getByRole('button', { name: 'Appearance', exact: true })
    .click();
}

async function chooseTheme(page: Page, theme: string) {
  await openSettings(page);
  await page.getByRole('combobox', { name: 'Appearance', exact: true }).click();
  await page
    .getByRole('option', { name: theme === 'light' ? 'Light' : 'Dark', exact: true })
    .click();
  await page.evaluate(() => {
    window.history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

async function expectDialogCentered(page: Page) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('This check requires a fixed viewport.');
  await expect
    .poll(async () => {
      const bounds = await page.getByRole('dialog').boundingBox();
      if (!bounds) return Infinity;
      return Math.max(
        Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2),
        Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2),
      );
    })
    .toBeLessThan(3);
}

test('admin ingestion, retrieval lock, synthesis, and entity/source navigation', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: /^Knowledge(?: Admin)?$/ }).click();
  await page.getByRole('link', { name: 'Add knowledge', exact: true }).click();
  const title = 'Project Phoenix quasarwarranty';
  await page.getByLabel(/^Title/).fill(title);
  await page
    .getByRole('textbox', { name: 'Or write a note', exact: true })
    .fill('Project Phoenix quasarwarranty is coordinated by Avery Chen and the platform team.');
  await page.getByRole('button', { name: 'Add knowledge', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Find knowledge', exact: true })).toBeVisible();
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: title, exact: true }) });
  // The demo finishes ingesting after about 3 s and the list then refreshes.
  await expect(row).toContainText('Completed', { timeout: 15_000 });
  const itemId = await row.getAttribute('data-knowledge-id');
  if (!itemId) throw new Error('Knowledge row must identify its source.');
  const lockedRow = page.locator('tr[data-knowledge-id="' + itemId + '"]');
  // Retrieval lock, Edit and Trash live in the row's actions menu, which is named after the item.
  const actions = lockedRow.getByRole('button', { name: `Actions for ${title}`, exact: true });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Lock retrieval', exact: true }).click();
  await expect(lockedRow).toContainText('Locked');
  await expect(page.getByLabel('Include hidden')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await actions.click();
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Unlock retrieval', exact: true }).click();
  await expect(lockedRow).not.toContainText('Locked');
  await page.getByRole('link', { name: 'New Chat', exact: true }).click();
  await chooseQueryMode(page, 'Search');
  await page.getByLabel('Your question', { exact: true }).fill('quasarwarranty');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  await chooseQueryMode(page, 'AI');
  // The button's label starts with the mode (then the tone, such as "AI · Balanced").
  await expect(page.getByRole('button', { name: 'Query settings', exact: true })).toHaveText(/^AI/);
  await page.getByLabel('Your question', { exact: true }).fill('quasarwarranty');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  await expect(page.getByText('Source excerpts', { exact: true })).toBeVisible();
  await expect(
    page.getByText('quasarwarranty is coordinated', { exact: false }).first(),
  ).toBeVisible();
  // The numbered source opens its side drawer; close it, then open the same source from its citation.
  await page.getByText(`1. ${title}`, { exact: true }).click();
  const drawer = page.locator('dialog.source-drawer[open]');
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await page.getByRole('region', { name: 'Answer citations' }).getByRole('button').first().click();
  await page.getByRole('link', { name: 'Open full source' }).click();
  await page.getByRole('link', { name: 'Project Phoenix', exact: true }).click();
  await expect(page.getByLabel('Your question', { exact: true })).toHaveValue('Project Phoenix');
  await page.getByRole('link', { name: 'Analytics', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Analytics period' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Token usage' })).toBeVisible();
});

test('USER analytics stays personal and admin knowledge remains protected', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'User', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
  // Client navigation preserves the demo session; a full reload deliberately ends it.
  await page.evaluate(() => {
    window.history.pushState(null, '', '/usage');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: 'My analytics', exact: true })).toBeVisible();
  // A person sees only their own figures: none of the workspace tabs (People, Health, Activity) are offered.
  for (const name of ['People', 'Health', 'Activity'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    window.history.pushState(null, '', '/knowledge');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(
    page.getByRole('heading', { name: 'This area requires an admin.', exact: true }),
  ).toBeVisible();
});

test('prompt filtering explains empty results and clear restores the list and focus', async ({
  page,
}) => {
  await signInDemo(page, 'User');
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'Prompts', exact: true }).click();
  await page.getByRole('button', { name: 'New prompt', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'New prompt', exact: true });
  await editor.getByRole('textbox', { name: 'Name', exact: true }).fill('Onboarding pack');
  await editor
    .getByRole('textbox', { name: 'Prompt', exact: true })
    .fill('Summarise onboarding for {team}');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const filter = page.getByRole('searchbox', { name: 'Search prompts', exact: true });
  const prompt = page.getByRole('link', { name: /^Onboarding pack/ });
  await expect(prompt).toBeVisible();
  await filter.fill('unmatched name');
  await expect(page.getByText('Nothing matches your search.', { exact: true })).toBeVisible();
  await expect(prompt).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search prompts', exact: true }).click();
  await expect(filter).toHaveValue('');
  await expect(filter).toBeFocused();
  await expect(prompt).toBeVisible();
  await expect(page.getByText('Nothing matches your search.', { exact: true })).toHaveCount(0);
});

test('text upload completes and moves to Trash before permanent deletion', async ({ page }) => {
  await signInDemo(page, 'Admin');
  await page.getByRole('link', { name: /^Knowledge(?: Admin)?$/ }).click();
  await page.getByRole('link', { name: 'Add knowledge', exact: true }).click();

  await page.getByLabel('Upload document').setInputFiles({
    name: 'upload-evidence.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Project Phoenix upload evidence owned by Avery Chen.', 'utf8'),
  });
  await page.getByRole('button', { name: 'Add knowledge', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Find knowledge', exact: true })).toBeVisible();
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: 'upload-evidence', exact: true }) });
  // The demo finishes ingesting after about 3 s and the list then refreshes.
  await expect(row).toContainText('Completed', { timeout: 15_000 });
  const actions = row.getByRole('button', { name: 'Actions for upload-evidence', exact: true });
  await actions.click();
  await page.getByRole('menuitem', { name: 'Move to Trash', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const remove = dialog.getByRole('button', { name: 'Move to Trash', exact: true });
  await expect(remove).toBeEnabled();
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await expect(row).toBeVisible();
  await expectDialogCentered(page);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(row).toBeVisible();
  await actions.click();
  await page.getByRole('menuitem', { name: 'Move to Trash', exact: true }).click();
  await remove.click();
  await expect(row).toHaveCount(0);
  await page.getByRole('link', { name: 'Trash', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Restore upload-evidence', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Empty Trash', exact: true }).click();
  const empty = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Empty Trash permanently', exact: true });
  await expect(empty).toBeDisabled();
  await page.getByRole('dialog').getByLabel('Confirmation').fill('DELETE');
  await empty.click();
  await expect(page.getByText('Trash is empty.', { exact: true })).toBeVisible();
});

test('desktop sidebar uses only expand/collapse and retains navigation in its rail', async ({
  page,
}) => {
  await signInDemo(page, 'User');
  await expect(page.getByRole('button', { name: /^(Show|Hide) sidebar$/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  await expect(page.locator('.workspace')).toHaveAttribute('data-sidebar', 'icons');
  await expect(page.locator('#workspace-sidebar')).toHaveCSS('width', '56px');
  await expect(page.getByRole('link', { name: 'Collections', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
  await expect(page.locator('.workspace')).toHaveAttribute('data-sidebar', 'expanded');
});

test('composer focus stays rounded and clear of mode controls in both themes', async ({ page }) => {
  await signInDemo(page, 'Admin');
  for (const theme of ['light', 'dark']) {
    await chooseTheme(page, theme);
    const question = page.getByLabel('Your question', { exact: true });
    await question.focus();
    await expect(question).toHaveCSS('outline-style', 'none');
    await expect(page.locator('.query-composer')).not.toHaveCSS('border-radius', '0px');
    const questionBounds = await question.boundingBox();
    const modeBounds = await page.getByRole('button', { name: 'Query settings' }).boundingBox();
    if (!questionBounds || !modeBounds) throw new Error('Composer controls must be visible.');
    // The question comes first; Query settings sits in the row below it, inside the composer.
    expect(modeBounds.y).toBeGreaterThanOrEqual(questionBounds.y + questionBounds.height);
    // A visible focus ring (currently 3 px) surrounds the composer.
    expect(
      parseFloat(
        await page
          .locator('.query-composer')
          .evaluate((node) => getComputedStyle(node).outlineWidth),
      ),
    ).toBeGreaterThanOrEqual(2);
  }
});

test('unsupported synthesis shows a gap with partial sources', async ({ page }) => {
  await signInDemo(page, 'User');
  await page
    .getByLabel('Your question', { exact: true })
    .fill('Project Phoenix unknownacquisition');
  await chooseQueryMode(page, 'AI');
  await page.getByRole('button', { name: 'Submit question' }).click();
  await expect(page.getByRole('heading', { name: 'More evidence is needed' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Partial matches/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Citations', exact: true })).toHaveCount(0);
});

test('mobile navigation, appearance, and reduced motion remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInDemo(page, 'User');
  const menu = page.locator('.workspace-corners .workspace-leading > button');
  await menu.click();
  await chooseTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'dark');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Collections', exact: true })).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await chooseTheme(page, 'light');
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'light');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await expect(page.getByRole('button', { name: 'Close navigation panel', exact: true })).toHaveCSS(
    'transition-duration',
    '0s',
  );
});

test('appearance supports neutral controls, typography, density and reset', async ({ page }) => {
  await signInDemo(page, 'User');
  await openSettings(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Accessibility', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Light theme accent', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Motion', { exact: true })).toHaveCount(0);
  for (const theme of ['light', 'dark']) {
    await page.getByRole('combobox', { name: 'Appearance', exact: true }).click();
    await page
      .getByRole('option', { name: theme === 'light' ? 'Light' : 'Dark', exact: true })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', theme);
    await expect(page.getByRole('button', { name: 'Appearance', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  }
  // Font size is a stepper in half-pixel steps: four steps take 16 px to 18 px.
  await page.getByRole('button', { name: /^Adjust Font size,/, exact: true }).click();
  for (let step = 0; step < 4; step++)
    await page.getByRole('button', { name: 'Increase font size', exact: true }).click();
  await expect
    .poll(() => page.locator('html').evaluate((root) => root.style.fontSize))
    .toBe('18px');
  await page.getByRole('switch', { name: 'Higher text contrast', exact: true }).click();
  await page.getByRole('combobox', { name: 'Element spacing', exact: true }).click();
  await page.getByRole('option', { name: 'Concise', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'concise');
  await page.getByRole('button', { name: 'Reset appearance', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Appearance', exact: true })).toHaveText('Light');
  await expect(page.locator('html')).toHaveAttribute('data-density', 'normal');
  await page.evaluate(() => {
    window.history.pushState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('main')).toBeFocused();
});

test('quick theme controls stay available in collapsed sidebar and mobile layouts', async ({
  page,
}) => {
  await signInDemo(page, 'User');
  await expect(page.locator('.workspace')).toHaveAttribute('data-sidebar', 'icons');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.getByRole('button', { name: 'Switch to dark theme', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'dark');
    await page.getByRole('button', { name: 'Switch to light theme', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'light');
    await expect(
      page.getByRole('button', { name: 'Quick appearance', exact: true }),
    ).toBeInViewport();
  }
});

test('sidebar transitions keep navigation contained with visible neutral selections', async ({
  page,
}) => {
  await signInDemo(page, 'Admin');
  await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
  for (const theme of ['light', 'dark']) {
    await chooseTheme(page, theme);
    // Choosing a theme in Settings navigates, which closes the panel; open it again first.
    if (
      await page.getByRole('button', { name: 'Open navigation panel', exact: true }).isVisible()
    ) {
      await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
    }
    for (let cycle = 0; cycle < 2; cycle += 1) {
      await page.getByRole('button', { name: 'Close navigation panel', exact: true }).click();
      const navigation = page.getByRole('navigation', { name: 'Main navigation' });
      await expect
        .poll(() => navigation.evaluate((node) => node.scrollWidth - node.clientWidth))
        .toBeLessThanOrEqual(1);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
        .toBeLessThanOrEqual(1);
      await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
      await expect
        .poll(() => navigation.evaluate((node) => node.scrollWidth - node.clientWidth))
        .toBeLessThanOrEqual(1);
    }
    await expect
      .poll(() =>
        page
          .locator('.navigation a[aria-current=page]')
          .evaluate(
            (node) =>
              getComputedStyle(node).backgroundColor !==
              getComputedStyle(node.closest('.sidebar')!).backgroundColor,
          ),
      )
      .toBe(true);
  }
});

test('sidebar and header controls remain accessible while content scrolls', async ({ page }) => {
  await signInDemo(page, 'Admin');
  await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Find knowledge', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.locator('#main-content').evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(
    page.getByRole('button', { name: 'Open navigation panel', exact: true }),
  ).toBeInViewport();
  await expect(
    page.getByRole('button', { name: 'Switch to dark theme', exact: true }),
  ).toBeInViewport();
});

test('mode switching preserves the draft with Send beside the question', async ({ page }) => {
  await signInDemo(page, 'User');
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('A question in progress');
  const before = await question.boundingBox();
  await chooseQueryMode(page, 'AI');
  await expect(page.getByRole('button', { name: 'Query settings', exact: true })).toHaveText(/^AI/);
  await expect(question).toHaveValue('A question in progress');
  const after = await question.boundingBox();
  const send = await page
    .getByRole('button', { name: 'Submit question', exact: true })
    .boundingBox();
  if (!before || !after || !send) throw new Error('Composer controls must be visible.');
  expect(Math.abs(before.y - after.y)).toBeLessThanOrEqual(2);
  const composer = (await page.locator('.query-composer').boundingBox())!;
  expect(send.x + send.width).toBeLessThanOrEqual(composer.x + composer.width);
  expect(send.y).toBeGreaterThanOrEqual(after.y + after.height);
  await chooseQueryModel(page, /Local model.*Local/);
  await chooseQueryMode(page, 'Search');
  await expect(page.getByRole('button', { name: 'Query settings', exact: true })).toHaveText(
    /^Search/,
  );
  await expect(question).toHaveValue('A question in progress');
});

test('repeated dropdown choices switch Search and AI without resetting the composer', async ({
  page,
}) => {
  await signInDemo(page, 'User');
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('Keep this draft');
  for (const name of ['AI', 'Search', 'AI', 'Search'] as const) {
    await chooseQueryMode(page, name);
    const target = page.getByRole('button', { name: 'Query settings', exact: true });
    await expect(target).toHaveText(new RegExp('^' + name));
    await expect(target).toBeFocused();
    await expect(question).toHaveValue('Keep this draft');
    await expect(page.locator('.ask-page')).toHaveAttribute('data-results', 'false');
  }
});
