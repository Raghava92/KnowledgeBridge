import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider, appearanceStorageKey, useTheme } from '../src/app/ThemeProvider';
import { appearanceProfileSchema, migrateAppearanceProfile } from '../src/domain/appearance';
import { prepareWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);
afterEach(() => vi.restoreAllMocks());
function Controls() {
  const theme = useTheme();
  return (
    <>
      <output aria-label="Current theme">{theme.preference}</output>
      <output aria-label="Preference error">{theme.error}</output>
      <button
        onClick={() => {
          theme.setPreference('microsoft-dark');
          theme.updateAppearance('fontFamily', 'literata');
          theme.updateAppearance('fontWeight', 500);
          theme.setSpacing('custom', 19);
          theme.setSendKey('enter');
        }}
      >
        Save profile
      </button>
      <button onClick={() => theme.setDefaultTheme('microsoft-dark')}>Default Midnight</button>
      <button onClick={() => theme.setPreference('microsoft-light')}>Use Ivory</button>
      <button onClick={theme.resetAppearance}>Reset</button>
    </>
  );
}
describe('account appearance persistence', () => {
  it('persists atomic consecutive tweaks and isolates accounts', async () => {
    const user = userEvent.setup();
    const view = render(
      <ThemeProvider userId="first">
        <Controls />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(JSON.parse(localStorage.getItem(appearanceStorageKey('first')) ?? '{}')).toMatchObject({
      theme: 'microsoft-dark',
      sendKey: 'enter',
      appearance: { fontFamily: 'literata', fontWeight: 500, spacing: 'custom', spacingPx: 19 },
    });
    view.rerender(
      <ThemeProvider userId="second">
        <Controls />
      </ThemeProvider>,
    );
    // A new account starts in the device's last theme (sign-in continuity), but none of the first account's own
    // preferences carry over.
    expect(screen.getByLabelText('Current theme')).toHaveTextContent('microsoft-dark');
    expect(document.documentElement.style.fontWeight).toBe('400');
    expect(localStorage.getItem(appearanceStorageKey('second'))).toBeNull();
    view.rerender(
      <ThemeProvider userId="first">
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('Current theme')).toHaveTextContent('microsoft-dark');
    expect(document.documentElement.style.fontWeight).toBe('500');
    expect(document.documentElement.style.getPropertyValue('--element-space')).toBe('19px');
  });
  it('applies a named default on login while last-used restores the last palette', async () => {
    const user = userEvent.setup();
    const view = render(
      <ThemeProvider userId="first">
        <Controls />
      </ThemeProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Default Midnight' }));
    await user.click(screen.getByRole('button', { name: 'Use Ivory' }));
    expect(screen.getByLabelText('Current theme')).toHaveTextContent('microsoft-light');
    view.rerender(
      <ThemeProvider userId="second">
        <Controls />
      </ThemeProvider>,
    );
    view.rerender(
      <ThemeProvider userId="first">
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('Current theme')).toHaveTextContent('microsoft-dark');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await user.click(screen.getByRole('button', { name: 'Use Ivory' }));
    view.rerender(
      <ThemeProvider userId="second">
        <Controls />
      </ThemeProvider>,
    );
    view.rerender(
      <ThemeProvider userId="first">
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('Current theme')).toHaveTextContent('microsoft-light');
  });
  it('discloses invalid/read/write storage instead of claiming durability', async () => {
    localStorage.setItem(appearanceStorageKey('first'), '{invalid');
    const view = render(
      <ThemeProvider userId="first">
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByLabelText('Preference error')).toHaveTextContent('could not be read');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save profile' }));
    expect(screen.getByLabelText('Preference error')).toHaveTextContent('only for this session');
    expect(screen.getByLabelText('Current theme')).toHaveTextContent('microsoft-dark');
    view.unmount();
    expect(document.documentElement.style.getPropertyValue('--element-space')).toBe('');
  });
  it('migrates compact settings and rejects unsupported values', () => {
    expect(
      appearanceProfileSchema.parse(migrateAppearanceProfile({ appearance: { compact: true } }))
        .appearance.spacing,
    ).toBe('concise');
    for (const appearance of [
      { spacingPx: 0 },
      { spacingPx: 33 },
      { spacingPx: 4.5 },
      { fontWeight: 950 },
      { fontWeight: 50 },
      { fontFamily: 'remote-url' },
    ])
      expect(appearanceProfileSchema.safeParse({ appearance }).success).toBe(false);
    expect(appearanceProfileSchema.safeParse({ defaultTheme: '__proto__' }).success).toBe(false);
  });
});
