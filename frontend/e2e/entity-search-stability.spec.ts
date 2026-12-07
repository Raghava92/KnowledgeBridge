import { expect, test } from '@playwright/test';
import { chooseQueryMode } from './query-mode';

for (const mode of ['Search', 'AI'] as const)
  test(
    'uploaded entity: repeated entity questions stay responsive in ' + mode,
    async ({ page }) => {
      test.setTimeout(90000);
      const failures: string[] = [];
      page.on('crash', () => failures.push('renderer crash'));
      page.on('pageerror', (error) => failures.push(error.message));
      await page.goto('/login');
      await page.getByRole('button', { name: 'Admin', exact: true }).click();
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.getByRole('link', { name: 'Knowledge', exact: true }).click();
      await page.getByRole('link', { name: 'Add knowledge', exact: true }).click();

      await page.getByLabel('Upload document').setInputFiles({
        name: 'skin-care.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Sunscreen protects skin. Cleanser removes impurities. '.repeat(20000)),
      });
      const upload = page.getByRole('dialog', { name: 'Add company knowledge', exact: true });
      await upload.getByText('More options', { exact: true }).click();
      await upload.getByRole('button', { name: 'Add entity', exact: true }).click();
      const editor = page.getByRole('dialog', { name: 'Add entity', exact: true });
      await editor.getByLabel('Name', { exact: true }).fill('Avery');
      await editor.getByLabel('Email', { exact: true }).fill('avery@example.com');
      await editor.getByLabel('Mobile / phone', { exact: true }).fill('987654321');
      await editor.getByRole('button', { name: 'Save entity', exact: true }).click();
      await page.getByRole('button', { name: 'Add knowledge', exact: true }).click();
      await expect(
        page.locator('tr[data-knowledge-id]').filter({ hasText: 'skin-care' }),
      ).toContainText('Completed', { timeout: 15000 });
      await page.getByRole('link', { name: 'skin-care', exact: true }).click();
      await expect(page.locator('.document-content')).toHaveCount(0);
      await page.getByRole('button', { name: 'Open skin-care.txt', exact: true }).click();
      await expect(page.getByRole('dialog').locator('pre')).toContainText(
        'Sunscreen protects skin',
      );
      await page.getByRole('dialog').getByRole('button', { name: 'Close dialog' }).click();
      await page.getByRole('link', { name: 'Edit knowledge', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Or write a note', exact: true })).toHaveValue(
        '',
      );
      await expect(
        page.getByRole('button', { name: 'Open skin-care.txt', exact: true }),
      ).toBeVisible();
      await page.getByRole('link', { name: 'New Chat', exact: true }).click();
      await chooseQueryMode(page, mode);
      // Entity matching is always on, so every round finds Avery.
      for (let cycle = 0; cycle < 4; cycle++) {
        await page.getByLabel('Your question', { exact: true }).fill('Avery');
        await page.getByRole('button', { name: 'Submit question', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Cancel request', exact: true })).toHaveCount(
          0,
        );
        const response = page.getByRole('region', { name: 'Query response', exact: true });
        await expect(
          response.getByRole('heading', { name: 'Avery', exact: true }).last(),
        ).toBeVisible();
        expect(failures).toEqual([]);
      }
      await expect(page.getByLabel('Your question', { exact: true })).toBeEditable();
      expect(failures).toEqual([]);
    },
  );
