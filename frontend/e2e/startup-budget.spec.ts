import { expect, test } from '@playwright/test';

test('production sign-in JavaScript stays within the transfer and request budgets', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeVisible();
  // Include scripts that would otherwise be deferred to the first idle callbacks.
  await page.waitForTimeout(7_000);
  const scripts = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter(
        (entry): entry is PerformanceResourceTiming =>
          entry instanceof PerformanceResourceTiming &&
          new URL(entry.name).origin === window.location.origin &&
          new URL(entry.name).pathname.endsWith('.js'),
      )
      .map((entry) => ({ file: new URL(entry.name).pathname, bytes: entry.transferSize })),
  );
  const bytes = scripts.reduce((total, script) => total + script.bytes, 0);
  console.log(`Sign-in JavaScript: ${scripts.length} requests, ${bytes} transferred bytes`);
  // The largest files first, so a budget failure says what to split.
  for (const script of [...scripts].sort((a, b) => b.bytes - a.bytes).slice(0, 12)) {
    console.log(`  ${script.bytes}\t${script.file}`);
  }
  expect(bytes).toBeGreaterThan(0);
  expect(scripts.length).toBeLessThanOrEqual(52);
  expect(bytes).toBeLessThanOrEqual(425_000);
});
