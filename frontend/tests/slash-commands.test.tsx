import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { matchingCommands } from '../src/domain/slashCommands';
import { appearanceProfileSchema } from '../src/domain/appearance';
import { appearanceStorageKey } from '../src/app/ThemeProvider';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);
describe('local slash controls', () => {
  it.each([
    ['theme', 'Theme & contrast'],
    ['fonts', 'Typography'],
    ['fonttype', 'Typography'],
    ['fontsize', 'Typography'],
    ['weight', 'Typography'],
    ['textspacing', 'Layout & reading'],
    ['elementspacing', 'Layout & reading'],
    ['iconsize', 'Layout & reading'],
  ])(
    'offers category reset inside /%s without retrieving or changing other preferences',
    async (command, category) => {
      const initial = appearanceProfileSchema.parse({
        theme: 'microsoft-dark',
        defaultTheme: 'last-used',
        sendKey: 'enter',
        appearance: {
          highContrast: true,
          fontFamily: 'literata',
          fontType: 'serif',
          fontSize: 19,
          spacing: 'custom',
          spacingPx: 22,
          lineHeight: 2,
          letterSpacing: 0.04,
          readingSpacing: 'custom',
        },
      });
      localStorage.setItem(appearanceStorageKey('test-user'), JSON.stringify(initial));
      const services = createUiServices();
      const query = vi.spyOn(services.knowledge, 'query');
      const { user } = renderWorkspace(services);
      const input = await screen.findByLabelText('Your question');
      await user.type(input, '/' + command);
      await user.keyboard('{Enter}');
      await user.click(screen.getByRole('button', { name: 'Reset ' + category }));
      const saved = appearanceProfileSchema.parse(
        JSON.parse(localStorage.getItem(appearanceStorageKey('test-user')) ?? '{}'),
      );
      expect(saved.sendKey).toBe('enter');
      if (category === 'Theme & contrast') {
        expect(saved.theme).toBe('microsoft-light');
        expect(saved.appearance.fontSize).toBe(19);
        expect(saved.appearance.spacingPx).toBe(22);
      } else if (category === 'Typography') {
        expect(saved.theme).toBe('microsoft-dark');
        expect(saved.appearance.fontSize).toBe(16);
        expect(saved.appearance.fontFamily).toBe('inter');
        expect(saved.appearance.spacingPx).toBe(22);
        expect(saved.appearance.highContrast).toBe(true);
      } else {
        expect(saved.theme).toBe('microsoft-dark');
        expect(saved.appearance.fontSize).toBe(19);
        expect(saved.appearance.lineHeight).toBe(1.6);
        expect(saved.appearance.spacing).toBe('normal');
      }
      expect(input).toHaveValue('');
      expect(input).toHaveFocus();
      expect(query).not.toHaveBeenCalled();
    },
  );
  it('filters only complete slash drafts and leaves paths and factual queries alone', () => {
    expect(matchingCommands('/')).toHaveLength(15);
    expect(matchingCommands('/t').map((command) => command.id)).toEqual([
      'theme',
      'textspacing',
      'tone',
    ]);
    for (const input of ['Find /theme docs', '/path/file.txt', '/unknown', '/theme guide'])
      expect(matchingCommands(input)).toHaveLength(0);
  });
  it('changes themes by keyboard, clears the command and never sends a query', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const input = await screen.findByLabelText('Your question');
    await user.type(input, '/theme');
    expect(screen.getByRole('button', { name: 'Submit question' })).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu', { name: 'theme options' })).toBeVisible();
    await user.keyboard('{End}{Enter}');
    // The last choice is Dark; Blur is on by default in a new browser.
    expect(document.documentElement).toHaveAttribute('data-color-mode', 'dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'blur-dark');
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(query).not.toHaveBeenCalled();
  });
  it('dismisses without sending, ignores IME and allows personal usage navigation', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const input = await screen.findByLabelText('Your question');
    await user.type(input, '/');
    expect(screen.getByRole('menuitem', { name: '/usage' })).toBeEnabled();
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(screen.queryByRole('menu', { name: 'theme options' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Slash commands' })).not.toBeInTheDocument();
    expect(input).toHaveValue('/');
    expect(query).not.toHaveBeenCalled();
  });
  it('applies font size and named fonts locally with validated input', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const input = await screen.findByLabelText('Your question');
    await user.type(input, '/fontsize');
    await user.keyboard('{Enter}');
    const size = screen.getByRole('spinbutton', { name: 'Font size' });
    fireEvent.change(size, { target: { value: '0' } });
    fireEvent.blur(size);
    expect(size).toHaveAttribute('aria-invalid', 'true');
    expect(document.documentElement.style.fontSize).toBe('16px');
    fireEvent.change(size, { target: { value: '19' } });
    fireEvent.keyDown(size, { key: 'Enter' });
    expect(document.documentElement.style.fontSize).toBe('19px');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await user.type(input, '/fonts');
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('menuitem', { name: 'Literata' }));
    expect(document.documentElement.style.fontFamily).toContain('Literata');
    expect(input).toHaveValue('');
    expect(query).not.toHaveBeenCalled();
  });
  it('lists commands in Settings and opens an authenticated guide', async () => {
    const { user } = renderWorkspace(createUiServices(), '/settings?section=commands');
    expect(await screen.findByRole('heading', { name: 'Slash commands' })).toBeVisible();
    expect(
      screen.getAllByText(
        /^\/(theme|fonts|fonttype|fontsize|iconsize|weight|textspacing|elementspacing|mode|models|shortcuts|tone|usage|rem|help)$/,
      ),
    ).toHaveLength(15);
    await user.click(screen.getByRole('link', { name: 'Read the guide' }));
    expect(await screen.findByRole('heading', { name: 'Guide' })).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Manage knowledge and models' }),
    ).not.toBeInTheDocument();
  });
});
