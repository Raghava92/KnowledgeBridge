import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Chooses AI or Search in the Query settings dialog's "Query mode" dropdown, then closes the dialog. */
export async function chooseQueryMode(page: Page, label: 'AI' | 'Search') {
  await openQuerySettings(page);
  const dialog = page.getByRole('dialog', { name: 'Query settings' });
  const mode = dialog.getByRole('combobox', { name: 'Query mode' });
  if (!(await mode.textContent())?.includes(label)) {
    await mode.click();
    await page.getByRole('option', { name: label, exact: true }).click();
  }
  await expect(mode).toContainText(label);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

/** Opens Query settings from the chat box (no-op when it is already open). */
export async function openQuerySettings(page: Page) {
  const trigger = page.getByRole('button', { name: 'Query settings', exact: true });
  if ((await trigger.getAttribute('aria-expanded')) === 'true') return;
  await trigger.click();
  await expect(page.getByRole('dialog', { name: 'Query settings' })).toBeVisible();
}

/** Picks a model in Query settings; choosing one closes the dialog. */
export async function chooseQueryModel(page: Page, name: string | RegExp) {
  await openQuerySettings(page);
  await page.getByRole('menuitemradio', { name }).click();
}
