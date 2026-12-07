import { expect, test } from '@playwright/test';

test('knowledge filters compose and clear at desktop and narrow widths', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
  await page.getByRole('combobox', { name: 'Ingestion status', exact: true }).click();
  await page.getByRole('option', { name: 'Failed', exact: true }).click();
  await page.getByRole('combobox', { name: 'Retrieval access', exact: true }).click();
  await page.getByRole('option', { name: 'Unlocked', exact: true }).click();
  await expect(page.locator('.knowledge-table--roster tbody > tr[data-knowledge-id]')).toHaveCount(
    1,
  );
  await expect(
    page.getByRole('link', { name: 'Ingestion needs attention', exact: true }),
  ).toBeVisible();
  await page.getByRole('combobox', { name: 'Retrieval access', exact: true }).click();
  await page.getByRole('option', { name: 'Locked', exact: true }).click();
  await expect(page.getByText(/No items match these filters/)).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(page.getByRole('button', { name: 'Clear filters', exact: true })).toBeVisible();
    expect(
      await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Ingestion status', exact: true })).toContainText(
    'All statuses',
  );
  await expect(page.getByRole('combobox', { name: 'Retrieval access', exact: true })).toContainText(
    'All sources',
  );
});

test('Settings discovery opens a category and preserves a narrow usable viewport', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search settings', exact: true }).fill('font weight');
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(page.locator('.settings-search-result')).toBeVisible();
    expect(
      await page.locator('main').evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
  }
  await page.locator('.settings-search-result').click();
  // The result opens Appearance and moves focus straight to the matching control (the Font weight stepper).
  await expect(
    page.getByRole('button', { name: /^Adjust Font weight,/, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Adjust Font weight,/, exact: true }),
  ).toBeFocused();
});
