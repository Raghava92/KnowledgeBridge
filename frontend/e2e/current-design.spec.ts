import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/*
 * The current appearance design: Light or Dark, each with Blur on or off (four themes), a header theme switch with a
 * Quick appearance menu, and one shared set of controls. Replaces the specs for the retired multi-palette picker
 * (appearance.spec.ts, fluent-controls.spec.ts); the protections they gave (readable text, focus rings, no overflow,
 * menus inside the window, fixed header controls) are checked here against the four current themes.
 */
const themes = [
  { name: 'Light', id: 'microsoft-light', mode: 'light', blur: false },
  { name: 'Dark', id: 'microsoft-dark', mode: 'dark', blur: false },
  { name: 'Light Blur', id: 'blur-light', mode: 'light', blur: true },
  { name: 'Dark Blur', id: 'blur-dark', mode: 'dark', blur: true },
] as const;

/** Signs in to the demo, starting in the given theme (the device theme and Blur carry into a new account). */
async function signIn(
  page: Page,
  role: 'User' | 'Admin',
  theme: (typeof themes)[number] = themes[0],
) {
  await page.addInitScript(
    ([id, blur]) => {
      localStorage.setItem('kb.theme', id as string);
      localStorage.setItem('kb.blur', String(blur));
    },
    [theme.id, theme.blur] as const,
  );
  await page.goto('/login');
  await page.getByRole('button', { name: role, exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme.id);
}

/** Moves inside the single-page app; a full page load would sign the demo person out. */
async function go(page: Page, path: string) {
  await page.evaluate((target) => {
    window.history.pushState(null, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

/** WCAG contrast of an element's text against its own background, composited over the page's solid colour. */
async function contrastOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      // Computed colours come as rgb()/rgba() (0-255) or, after color-mix(), as color(srgb r g b / a) with 0-1 channels.
      const parse = (value: string) => {
        const numbers = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
        const scale = value.startsWith('color(') ? 255 : 1;
        return {
          r: numbers[0]! * scale,
          g: numbers[1]! * scale,
          b: numbers[2]! * scale,
          a: numbers[3] ?? 1,
        };
      };
      const over = (top: ReturnType<typeof parse>, under: ReturnType<typeof parse>) => ({
        r: top.r * top.a + under.r * (1 - top.a),
        g: top.g * top.a + under.g * (1 - top.a),
        b: top.b * top.a + under.b * (1 - top.a),
        a: 1,
      });
      const layers: ReturnType<typeof parse>[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const color = parse(getComputedStyle(node).backgroundColor);
        if (color.a > 0) layers.push(color);
        if (color.a >= 1) break;
      }
      // The page's solid colour may be written as hex; the browser converts it to rgb on a probe element.
      const probe = document.createElement('span');
      probe.style.color = 'var(--solid-fallback, #FFFFFF)';
      document.body.append(probe);
      let background = parse(getComputedStyle(probe).color);
      probe.remove();
      for (const layer of layers.reverse()) background = over(layer, background);
      const text = over(parse(getComputedStyle(element).color), background);
      const luminance = (c: { r: number; g: number; b: number }) => {
        const channel = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
      };
      const [light, dark] = [luminance(text), luminance(background)].sort((a, b) => b - a);
      return (light! + 0.05) / (dark! + 0.05);
    });
}

test('Settings offers Light and Dark with a separate Blur switch, and every combination applies', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'User');
  await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const selector = page.getByRole('combobox', { name: 'Appearance', exact: true });
  const blur = page.getByRole('switch', { name: 'Blur effects', exact: true });
  for (const theme of themes) {
    await selector.click();
    const choices = page.getByRole('listbox', { name: 'Appearance', exact: true });
    await expect(choices.getByRole('option')).toHaveText(['Light', 'Dark']);
    const bounds = (await choices.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    await choices
      .getByRole('option', { name: theme.mode === 'dark' ? 'Dark' : 'Light', exact: true })
      .click();
    if (((await blur.getAttribute('aria-checked')) === 'true') !== theme.blur) await blur.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.id);
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', theme.mode);
  }
  await page.getByRole('button', { name: 'Reset appearance', exact: true }).click();
  await expect(selector).toHaveText('Light');
  await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'light');
});

test('the header theme switch and Quick appearance stay in the window and outside the scrolling content', async ({
  page,
}) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await signIn(page, 'User');
    const toggle = page.getByRole('button', { name: 'Switch to dark theme', exact: true });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light theme', exact: true }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Quick appearance', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Quick appearance', exact: true });
    await expect(menu).toBeVisible();
    const bounds = (await menu.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);
    await page.keyboard.press('Escape');
    // The header controls are not inside the page's scroller, so scrolling never moves them.
    await go(page, '/settings?section=guide');
    const before = (await page
      .getByRole('button', { name: 'Switch to light theme', exact: true })
      .boundingBox())!;
    await page.locator('#main-content').evaluate((main) => {
      main.scrollTop = main.scrollHeight;
    });
    await expect(
      page.getByRole('button', { name: 'Switch to light theme', exact: true }),
    ).toBeInViewport();
    expect(
      (await page
        .getByRole('button', { name: 'Switch to light theme', exact: true })
        .boundingBox())!.y,
    ).toBe(before.y);
    expect(
      await page
        .locator('#main-content')
        .evaluate((main) => main.contains(document.querySelector('.theme-control'))),
    ).toBe(false);
    await page.context().clearCookies();
  }
});

test('Knowledge status and destructive text stay readable in all four themes', async ({ page }) => {
  test.setTimeout(90_000);
  for (const theme of themes) {
    await signIn(page, 'Admin', theme);
    await go(page, '/knowledge');
    await expect(page.locator('tr[data-knowledge-id]').first()).toBeVisible();
    expect(
      await contrastOf(page, '.knowledge-table .status-badge, .knowledge-table [data-status]'),
      theme.name + ' status',
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      await contrastOf(page, '.page-actions .button.is-trash, .page-actions .destructive-action'),
      theme.name + ' Trash',
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      await contrastOf(page, '.knowledge-table .text-link'),
      theme.name + ' titles',
    ).toBeGreaterThanOrEqual(4.5);
  }
});

test('actions menus are compact, inside the window and closable by keyboard in every theme', async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const theme of themes) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await signIn(page, 'Admin', theme);
      await go(page, '/knowledge');
      const trigger = page.getByRole('button', { name: /^Actions for / }).first();
      await trigger.click();
      const menu = page.getByRole('menu', { name: /^Actions for / });
      await expect(menu).toBeVisible();
      const bounds = (await menu.boundingBox())!;
      expect(bounds.width, theme.name + ' width').toBeLessThanOrEqual(280);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);
      expect(
        await menu.evaluate(
          (node) => node.scrollHeight <= node.clientHeight && node.scrollWidth <= node.clientWidth,
        ),
      ).toBe(true);
      await expect(menu.getByRole('menuitem').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

test('the composer grows with lines of text, never with focus, and keeps its controls inside it', async ({
  page,
}) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await signIn(page, 'User');
    const question = page.getByRole('textbox', { name: 'Your question', exact: true });
    const composer = page.locator('.query-composer');
    const resting = (await composer.boundingBox())!.height;
    await question.focus();
    expect((await composer.boundingBox())!.height).toBe(resting);
    // Three lines of text (the Ctrl + Enter line break itself is covered by the unit tests).
    await question.fill('First line\nSecond line\nThird line');
    await expect(question).toHaveValue('First line\nSecond line\nThird line');
    // The box resizes on the next frame after the text changes.
    await expect.poll(async () => (await composer.boundingBox())!.height).toBeGreaterThan(resting);
    const box = (await composer.boundingBox())!;
    for (const name of ['Query settings', 'Add sources', 'Submit question']) {
      const control = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(control.x).toBeGreaterThanOrEqual(box.x);
      expect(control.x + control.width).toBeLessThanOrEqual(box.x + box.width);
    }
    await page.context().clearCookies();
  }
});

test('keyboard focus is visible on composer buttons, a pointer click shows no ring', async ({
  page,
}) => {
  await signIn(page, 'User');
  const settings = page.getByRole('button', { name: 'Query settings', exact: true });
  await page.getByRole('textbox', { name: 'Your question', exact: true }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const focused = page.locator(':focus');
  await expect(focused).toHaveCSS('outline-style', 'solid');
  await settings.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Query settings' })).toHaveCount(0);
  await page.mouse.click(5, 400);
  await settings.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
});

// Kept from the retired appearance.spec.ts: these still describe the current design.
test('search field focus stays contained on History, Requests and Prompts', async ({ page }) => {
  await signIn(page, 'User');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    for (const [tab, label] of [
      ['', 'Search history'],
      ['Requests', 'Find a request'],
      ['Prompts', 'Search prompts'],
    ] as const) {
      if (width <= 800)
        await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
      await page.getByRole('link', { name: 'Collections', exact: true }).click();
      if (tab) await page.getByRole('button', { name: tab, exact: true }).click();
      const input = page.getByRole('searchbox', { name: label, exact: true });
      await expect(input).toBeVisible();
      await input.focus();
      await expect(input).toHaveCSS('outline-style', 'solid');
      const bounds = (await input.boundingBox())!;
      const main = (await page.locator('#main-content').boundingBox())!;
      expect(bounds.x - 4).toBeGreaterThanOrEqual(main.x);
      expect(bounds.x + bounds.width + 4).toBeLessThanOrEqual(main.x + main.width);
      await input.fill('Keep this filter');
      await expect(input).toHaveValue('Keep this filter');
      await page.getByRole('button', { name: 'Clear ' + label.toLowerCase(), exact: true }).click();
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
    }
  }
});

test('Trash retention choices fit the reading area and remain keyboard reachable on short screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await signIn(page, 'Admin');
  await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
  await page.getByRole('link', { name: 'Trash', exact: true }).click();
  const retention = page.getByRole('combobox', { name: 'Auto-delete after', exact: true });
  await retention.click();
  const reading = (await page.locator('#main-content').boundingBox())!;
  const choices = page.getByRole('listbox', { name: 'Auto-delete after', exact: true });
  await choices.evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  const bounds = (await choices.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(reading.y);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(reading.y + reading.height);
  await page.keyboard.press('End');
  await expect(choices.getByRole('option').last()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(retention).toHaveText('30 days');
});

test('mobile footer routes close navigation and focus the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'User');
  await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.locator('main')).toBeFocused();
  await expect(page.getByRole('navigation', { name: 'Main navigation', exact: true })).toHaveCount(
    0,
  );
  await go(page, '/');
  await page.getByRole('button', { name: 'Open navigation panel', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Open navigation panel', exact: true }),
  ).toBeFocused();
});

test('higher contrast and forced colors retain plain, usable controls', async ({ page }) => {
  await signIn(page, 'User');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('switch', { name: 'Higher text contrast' }).click();
  await expect(page.locator('body')).toHaveCSS('background-image', 'none');
  await expect(page.locator('.settings-page')).toHaveCSS('backdrop-filter', 'none');
  await go(page, '/');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).not.toBeVisible();
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const question = page.getByRole('textbox', { name: 'Your question', exact: true });
  await question.fill('Who coordinates onboarding?');
  await expect(question).toHaveValue('Who coordinates onboarding?');
  await expect(page.getByRole('button', { name: 'Submit question', exact: true })).toBeEnabled();
  await expect(page.locator('.query-composer')).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.query-composer')).toHaveCSS('background-image', 'none');
});
