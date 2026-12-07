import AxeBuilder from '@axe-core/playwright';
import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/**
 * Automated WCAG 2.1 A and AA audit with axe-core over the sign-in page and every main page of the demo, in the light
 * and dark themes. Serious and critical findings fail the test; moderate and minor ones are attached to the report.
 * Automated checks find roughly a third of real barriers: docs/ACCESSIBILITY.md lists the manual checks that remain.
 */
const pages = [
  '/home',
  '/knowledge',
  '/collections',
  '/plugins',
  '/models',
  '/access',
  '/usage',
  '/reviews',
  '/requests',
  '/privacy',
  '/settings',
  '/account',
  '/help',
];
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

type Finding = { page: string; theme: string; rule: string; impact: string; targets: string[] };

async function audit(page: Page, path: string, theme: string): Promise<Finding[]> {
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  return result.violations.map((violation) => ({
    page: path,
    theme,
    rule: violation.id,
    impact: violation.impact ?? 'unknown',
    targets: violation.nodes.slice(0, 5).map((node) => node.target.join(' ')),
  }));
}

/**
 * In-app navigation: the demo keeps its session in memory, so a full page load would sign out. Some addresses are kept
 * for old links and redirect (for example /reviews to a Knowledge tab); the page that finally shows is returned.
 */
async function visit(page: Page, path: string): Promise<string> {
  await page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  let settled = '';
  await expect
    .poll(async () => {
      const now = await page.evaluate(() => window.location.pathname + window.location.search);
      const stable = now === settled;
      settled = now;
      return stable;
    }, { intervals: [150, 250, 400] })
    .toBe(true);
  return settled;
}

function blocking(findings: Finding[]): Finding[] {
  return findings.filter(
    (finding) => finding.impact === 'serious' || finding.impact === 'critical',
  );
}

test('the sign-in page has no serious accessibility barriers', async ({ page }, testInfo) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  const findings = await audit(page, '/login', 'default');
  await testInfo.attach('axe-login.json', {
    body: JSON.stringify(findings, null, 2),
    contentType: 'application/json',
  });
  expect(blocking(findings)).toEqual([]);
});

test('every main page has no serious accessibility barriers in light and dark', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  const findings: Finding[] = [];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const scheme of ['light', 'dark'] as const) {
    // The app keeps its own theme (it does not follow the system setting), so switch with its toggle.
    const toggle = page.getByRole('button', { name: 'Switch to ' + scheme + ' theme' });
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.locator('html')).toHaveAttribute(
      'data-theme',
      new RegExp('-' + scheme + '$'),
    );
    const audited = new Set<string>();
    for (const path of pages) {
      const shown = await visit(page, path);
      if (audited.has(shown)) continue;
      audited.add(shown);
      await expect(page.locator('main, [role="main"]').first()).toBeVisible();
      findings.push(...(await audit(page, shown, scheme)));
    }
  }
  // Kept in test-results even when the test fails, so the findings can be read and fixed.
  await writeFile(testInfo.outputPath('axe-pages.json'), JSON.stringify(findings, null, 2));
  expect(blocking(findings)).toEqual([]);
});
