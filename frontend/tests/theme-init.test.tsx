import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider, appearanceStorageKey, useTheme } from '../src/app/ThemeProvider';
import { BLUR_STORAGE_KEY, THEME_STORAGE_KEY } from '../src/domain/themes';

const runInit = new Function(readFileSync(resolve(__dirname, '../public/theme-init.js'), 'utf8'));

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.colorMode;
});

it.each([
  ['microsoft-light', null, 'blur-light', 'light'],
  ['microsoft-light', 'false', 'microsoft-light', 'light'],
  ['microsoft-dark', null, 'blur-dark', 'dark'],
  ['microsoft-dark', 'true', 'blur-dark', 'dark'],
  ['blur-light', null, 'blur-light', 'light'],
  ['blur-dark', null, 'blur-dark', 'dark'],
  ['blur-dark', 'false', 'microsoft-dark', 'dark'],
  ['blur-plain-light', null, 'blur-light', 'light'],
  ['blur-plain-dark', null, 'blur-dark', 'dark'],
  ['blur-blue-light', null, 'blur-light', 'light'],
  ['blur-mono-dark', null, 'blur-dark', 'dark'],
])('hydrates the saved mode %s with blur flag %s before paint', (saved, blur, theme, mode) => {
  localStorage.setItem(THEME_STORAGE_KEY, saved);
  if (blur !== null) localStorage.setItem(BLUR_STORAGE_KEY, blur);
  runInit();
  expect(document.documentElement.dataset.theme).toBe(theme);
  expect(document.documentElement.dataset.colorMode).toBe(mode);
});

it('keeps blur when the account changes, and persists the explicit off state', async () => {
  localStorage.setItem(
    appearanceStorageKey('reader'),
    JSON.stringify({ defaultTheme: 'blur-plain-dark' }),
  );
  function Pick() {
    const { setBlur } = useTheme();
    return (
      <>
        <button onClick={() => setBlur(true)}>Enable blur</button>
        <button onClick={() => setBlur(false)}>Disable blur</button>
      </>
    );
  }
  const user = userEvent.setup();
  const view = render(
    <ThemeProvider userId="guest">
      <Pick />
    </ThemeProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Enable blur' }));
  expect(document.documentElement.dataset.theme).toBe('blur-light');
  view.rerender(
    <ThemeProvider userId="reader">
      <Pick />
    </ThemeProvider>,
  );
  expect(document.documentElement.dataset.theme).toBe('blur-dark');
  expect(localStorage.getItem(BLUR_STORAGE_KEY)).toBe('true');
  await user.click(screen.getByRole('button', { name: 'Disable blur' }));
  runInit();
  expect(document.documentElement.dataset.theme).toBe('microsoft-dark');
  expect(localStorage.getItem(BLUR_STORAGE_KEY)).toBe('false');
});
