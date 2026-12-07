import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import { isThemePreference, replacementTheme } from '../src/domain/themes';
import { ThemeProvider, useTheme } from '../src/app/ThemeProvider';

beforeEach(prepareWorkspace);
afterEach(() => vi.restoreAllMocks());

describe('Theme appearance', () => {
  it('switches color mode by keyboard in one step and keeps focus on the toolbar control', async () => {
    const { user } = renderWorkspace(createUiServices());
    await screen.findByLabelText('Your question');
    const trigger = screen.getByRole('button', { name: 'Switch to dark theme' });
    trigger.focus();
    await user.keyboard('{Enter}');
    // Blur is on by default in a new browser, so Dark is the blurred dark theme.
    expect(document.documentElement).toHaveAttribute('data-color-mode', 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-dark');
    expect(trigger).toHaveAccessibleName('Switch to light theme');
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('offers Light and Dark in Appearance with a separate persistent Blur switch', async () => {
    const { user } = renderWorkspace(createUiServices());
    await screen.findByLabelText('Your question');
    await user.click(await screen.findByRole('link', { name: 'Settings' }));
    const theme = await screen.findByRole('combobox', { name: 'Appearance' });
    await user.click(theme);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Light',
      'Dark',
    ]);
    await user.click(screen.getByRole('option', { name: 'Dark' }));
    // Blur starts on in a new browser; the switch turns it off and on independently of Light and Dark.
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-dark');
    await user.click(screen.getByRole('switch', { name: 'Blur effects' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'microsoft-dark');
    expect(localStorage.getItem('kb.blur')).toBe('false');
    await user.click(screen.getByRole('button', { name: /^Reset appearance$/ }));
    expect(screen.getByRole('combobox', { name: 'Appearance' })).toHaveTextContent('Light');
    expect(document.documentElement).toHaveAttribute('data-theme', 'microsoft-light');
    await user.click(screen.getByRole('switch', { name: 'Blur effects' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-light');
  });

  it('accepts only the base preferences and keeps the brightness of older choices', () => {
    expect(isThemePreference('microsoft-light')).toBe(true);
    expect(isThemePreference('microsoft-dark')).toBe(true);
    for (const value of ['blur-dark', 'blur-plain-light', 'system', '__proto__', 'constructor']) {
      expect(isThemePreference(value)).toBe(false);
    }
    expect(replacementTheme('blur-mono-dark')).toBe('microsoft-dark');
    expect(replacementTheme('blur-plain-light')).toBe('microsoft-light');
    expect(replacementTheme('obsidian')).toBe('microsoft-dark');
    expect(replacementTheme('ivory')).toBe('microsoft-light');
  });

  it('keeps explicit palettes independent of OS changes', async () => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    vi.spyOn(window, 'matchMedia').mockReturnValue(media);
    function Controls() {
      const { setPreference } = useTheme();
      return (
        <>
          <button onClick={() => setPreference('microsoft-dark')}>Use Ivory</button>
          <button onClick={() => setPreference('microsoft-light')}>Use Light</button>
        </>
      );
    }
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    const change = (matches: boolean) => {
      const event = new Event('change');
      Object.defineProperty(event, 'matches', { value: matches });
      act(() => {
        media.dispatchEvent(event);
      });
    };
    change(true);
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-light');
    await user.click(screen.getByRole('button', { name: 'Use Ivory' }));
    change(false);
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    await user.click(screen.getByRole('button', { name: 'Use Light' }));
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-light');
  });

  it('defaults to collapsed navigation with tooltips and removes them when labels are expanded', async () => {
    const { user } = renderWorkspace(createUiServices());
    await screen.findByLabelText('Your question');
    expect(screen.getByRole('button', { name: 'Open navigation panel' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    for (const label of ['New Chat', 'Collections', 'Settings', 'Account']) {
      const control = screen.getByRole('link', { name: label });
      expect(control).toHaveAttribute('data-tooltip', label);
      expect(control).not.toHaveAttribute('title');
      await user.hover(control);
      // Tooltips appear after a short hover delay.
      expect(await screen.findByRole('tooltip', { name: label })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'Open navigation panel' }));
    for (const label of ['New Chat', 'Collections', 'Settings', 'Account']) {
      const control = screen.getByRole('link', { name: label });
      expect(control).not.toHaveAttribute('data-tooltip');
      await user.hover(control);
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    }
  });

  it('uses one described expand/collapse control without hiding desktop navigation', async () => {
    const { user } = renderWorkspace(createUiServices());
    await screen.findByLabelText('Your question');
    await user.click(screen.getByRole('button', { name: 'Open navigation panel' }));
    const collapse = screen.getByRole('button', { name: 'Close navigation panel' });
    await user.unhover(collapse);
    await user.hover(collapse);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Close navigation panel');
    await user.click(collapse);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open navigation panel' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('button', { name: /^(Show|Hide) sidebar$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open navigation panel' }));
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
  });
});
