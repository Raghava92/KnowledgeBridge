import { expect, test } from '@playwright/test';

const luminance = (color: string) => {
  const parts = color
    .match(/\d+(?:\.\d+)?/g)!
    .slice(0, 3)
    .map((part) => {
      const value = Number(part) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
  return parts[0]! * 0.2126 + parts[1]! * 0.7152 + parts[2]! * 0.0722;
};
const contrast = (a: string, b: string) => {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
};

test('chat entry requests frame and chat modules in parallel', async ({ page }) => {
  // Reads the dev server's per-file module requests; a production build bundles them, so there is nothing to watch.
  test.skip(Boolean(process.env.KB_E2E_BASE_URL), 'dev server only');
  const started = new Set<string>();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  for (const name of ['AppShell', 'AskPage']) {
    await page.route(`**/src/**/${name}.tsx*`, async (route) => {
      started.add(name);
      await gate;
      await route.continue();
    });
  }
  try {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Admin', exact: true }).click();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect.poll(() => started.size).toBe(2);
  } finally {
    release();
  }
  await expect(page.getByRole('textbox', { name: 'Your question', exact: true })).toBeVisible();
});

/** Paints an element's background over everything behind it and returns the colour a person sees, as rgb(). */
async function seen(locator: import('@playwright/test').Locator) {
  return locator.evaluate((element) => {
    const parse = (value: string) => {
      const n = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1];
      const k = value.startsWith('color(') ? 255 : 1;
      return { r: n[0]! * k, g: n[1]! * k, b: n[2]! * k, a: n[3] ?? 1 };
    };
    const layers: ReturnType<typeof parse>[] = [];
    for (let node: Element | null = element; node; node = node.parentElement) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color.a > 0) layers.push(color);
      if (color.a >= 1) break;
    }
    const probe = document.createElement('span');
    probe.style.color = 'var(--solid-fallback, #FFFFFF)';
    document.body.append(probe);
    let out = parse(getComputedStyle(probe).color);
    probe.remove();
    for (const top of layers.reverse())
      out = {
        r: top.r * top.a + out.r * (1 - top.a),
        g: top.g * top.a + out.g * (1 - top.a),
        b: top.b * top.a + out.b * (1 - top.a),
        a: 1,
      };
    return 'rgb(' + [out.r, out.g, out.b].map(Math.round).join(', ') + ')';
  });
}

test('all four themes give visible hover and selection in the navigation, and nothing moves', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    localStorage.setItem('kb.blur', 'false');
    localStorage.setItem('kb.theme', 'microsoft-light');
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  for (const [mode, blur, id] of [
    ['light', false, 'microsoft-light'],
    ['dark', false, 'microsoft-dark'],
    ['light', true, 'blur-light'],
    ['dark', true, 'blur-dark'],
  ] as const) {
    const toggle = page.getByRole('button', { name: 'Switch to ' + mode + ' theme', exact: true });
    if (await toggle.count()) await toggle.click();
    await page.getByRole('button', { name: 'Quick appearance', exact: true }).click();
    const blurItem = page
      .getByRole('menu', { name: 'Quick appearance' })
      .getByRole('menuitemcheckbox');
    if (((await blurItem.getAttribute('aria-checked')) === 'true') !== blur) await blurItem.click();
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).toHaveAttribute('data-theme', id);
    await page.getByRole('link', { name: 'New Chat', exact: true }).click();
    const link = page.getByRole('link', { name: 'Collections', exact: true });
    await page.mouse.move(700, 400);
    const resting = await seen(link);
    await link.hover();
    await expect.poll(() => seen(link), id + ' hover').not.toBe(resting);
    const hover = await seen(link);
    expect(contrast(hover, resting), id + ' hover is visible').toBeGreaterThan(1.05);
    const ink = await link.locator('.nav-icon').evaluate((node) => getComputedStyle(node).color);
    expect(contrast(ink, hover), id + ' icon on hover').toBeGreaterThanOrEqual(3);
    await link.click();
    await page.mouse.move(700, 400);
    await expect.poll(() => seen(link), id + ' selected').not.toBe(resting);
    await expect(link).toHaveCSS('transform', 'none');
    await expect(page.getByRole('link', { name: 'Plugins', exact: true })).toBeVisible();
  }
});

test('request filters align and dialogs/presses have no spatial pop', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await page.getByRole('button', { name: 'Requests', exact: true }).click();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.waitForTimeout(400);
    // one snapshot of both boxes, so a page that is still settling cannot move one between the two measurements
    const [search, filter] = await page.evaluate(() =>
      ['input[type=search]', '.request-filters .select-trigger'].map((selector) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return { y: box.y, height: box.height };
      }),
    );
    expect(search!.height).toBe(filter!.height);
    if (width === 1280) expect(search!.y).toBe(filter!.y);
  }
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px';
  });
  const largeSearch = await page.getByRole('searchbox', { name: 'Find a request' }).boundingBox();
  const largeFilter = await page.getByRole('combobox', { name: 'Request filter' }).boundingBox();
  expect(largeSearch!.height).toBe(largeFilter!.height);
  expect(largeSearch!.height).toBeGreaterThan(36);
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('font-size');
  });
  const create = page.getByRole('button', { name: 'New request', exact: true });
  await create.hover();
  await page.mouse.down();
  await expect(create).toHaveCSS('scale', 'none');
  await page.mouse.up();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('transform', 'none');
  await dialog.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await create.click();
  await expect(page.getByRole('dialog')).toHaveCSS('animation-name', 'none');
});
