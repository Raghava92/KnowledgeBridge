import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import {
  appearanceProfileSchema,
  defaultAppearance,
  fontCatalog,
  fontOptions,
  migrateAppearanceProfile,
} from '../src/domain/appearance';
import { appearanceStorageKey } from '../src/app/ThemeProvider';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import { NumberField } from '../src/components/ui/NumberField';

beforeEach(prepareWorkspace);
it('changes the font size with its stepper and puts it back with Reset Typography, keeping focus on the reset', async () => {
  const { user } = renderWorkspace(createUiServices(), '/settings');
  await user.click(await screen.findByRole('button', { name: /^Adjust Font size,/ }));
  await user.click(screen.getByRole('button', { name: 'Increase font size' }));
  await user.click(screen.getByRole('button', { name: 'Increase font size' }));
  expect(screen.getByRole('button', { name: /^Adjust Font size,/ })).toHaveTextContent('17 px');
  await user.click(screen.getByRole('button', { name: 'Reset Typography' }));
  expect(screen.getByRole('button', { name: 'Reset Typography' })).toHaveFocus();
  expect(screen.getByRole('button', { name: /^Adjust Font size,/ })).toHaveTextContent('16 px');
});
it.each(['Theme & contrast', 'Typography', 'Layout & reading'])(
  'resets only %s and persists the other categories',
  async (category) => {
    const initial = appearanceProfileSchema.parse({
      theme: 'microsoft-dark',
      defaultTheme: 'microsoft-dark',
      sendKey: 'enter',
      appearance: {
        highContrast: true,
        fontFamily: 'literata',
        fontType: 'serif',
        fontSize: 19,
        fontWeight: 500,
        spacing: 'custom',
        spacingPx: 21,
        readingSpacing: 'custom',
        lineHeight: 1.9,
        letterSpacing: 0.04,
      },
    });
    localStorage.setItem(appearanceStorageKey('test-user'), JSON.stringify(initial));
    const { user } = renderWorkspace(createUiServices(), '/settings');
    await user.click(await screen.findByRole('button', { name: 'Reset ' + category }));
    const saved = appearanceProfileSchema.parse(
      JSON.parse(localStorage.getItem(appearanceStorageKey('test-user')) ?? '{}'),
    );
    expect(saved.sendKey).toBe('enter');
    if (category === 'Theme & contrast') {
      expect(saved.theme).toBe('microsoft-light');
      expect(saved.defaultTheme).toBe('last-used');
      expect(saved.appearance).toEqual({ ...initial.appearance, highContrast: false });
    } else if (category === 'Typography') {
      expect(saved).toEqual({
        ...initial,
        appearance: {
          ...initial.appearance,
          fontSize: defaultAppearance.fontSize,
          fontFamily: defaultAppearance.fontFamily,
          fontType: defaultAppearance.fontType,
          fontWeight: defaultAppearance.fontWeight,
        },
      });
    } else {
      expect(saved).toEqual({
        ...initial,
        appearance: {
          ...initial.appearance,
          spacing: 'normal',
          spacingPx: 12,
          readingSpacing: 'standard',
          lineHeight: 1.6,
          letterSpacing: 0,
        },
      });
    }
  },
);
it('rejects empty, fractional and out-of-range custom element spacing', () => {
  const applied: number[] = [];
  render(
    <NumberField
      label="Custom spacing"
      unit="px"
      value={12}
      min={4}
      max={32}
      step={1}
      validate={(value) => Number.isInteger(value) && value >= 4 && value <= 32}
      onApply={(value) => applied.push(value)}
    />,
  );
  const field = screen.getByRole('spinbutton', { name: 'Custom spacing' });
  for (const value of ['', '3', '33', '12.5']) {
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
    expect(field).toHaveAttribute('aria-invalid', 'true');
  }
  expect(applied).toEqual([]);
  fireEvent.change(field, { target: { value: '18' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(applied).toEqual([18]);
});
it('migrates removed themes and legacy font types without losing unrelated preferences', () => {
  expect(
    appearanceProfileSchema.parse(
      migrateAppearanceProfile({
        theme: 'retired-palette',
        defaultTheme: 'retired-palette',
        sendKey: 'enter',
        appearance: {
          fontFamily: 'serif',
          fontSize: 19,
          spacing: 'custom',
          spacingPx: 22,
          readingSpacing: 'relaxed',
        },
      }),
    ),
  ).toMatchObject({
    theme: 'microsoft-light',
    defaultTheme: 'last-used',
    sendKey: 'enter',
    appearance: {
      fontFamily: 'literata',
      fontType: 'serif',
      fontSize: 19,
      spacingPx: 22,
      lineHeight: 1.85,
    },
  });
  // Every catalogue font is offered once, under its own type, including the self-hosted families added later.
  expect(fontOptions.map((font) => font.value)).toEqual(Object.keys(fontCatalog));
  expect(fontOptions).toEqual(
    expect.arrayContaining([
      { value: 'inter', label: 'Inter', type: 'sans' },
      { value: 'allo', label: 'Allo', type: 'sans' },
      { value: 'literata', label: 'Literata', type: 'serif' },
      { value: 'katagami-serif', label: 'Katagami Serif', type: 'serif' },
      { value: 'geist-mono', label: 'Geist Mono', type: 'mono' },
      { value: 'paper-mono', label: 'Paper Mono', type: 'mono' },
    ]),
  );
  expect(new Set(fontOptions.map((font) => font.type))).toEqual(new Set(['sans', 'serif', 'mono']));
});
it.each([
  ['humanist', 'plus-jakarta-sans', 'sans'],
  ['classic', 'plus-jakarta-sans', 'sans'],
  ['reading', 'plus-jakarta-sans', 'sans'],
  ['arial', 'plus-jakarta-sans', 'sans'],
  ['serif', 'literata', 'serif'],
  ['georgia', 'literata', 'serif'],
  ['cambria', 'literata', 'serif'],
  ['mono', 'geist-mono', 'mono'],
  ['consolas', 'geist-mono', 'mono'],
  ['source-serif', 'literata', 'serif'],
  ['jetbrains-mono', 'geist-mono', 'mono'],
  ['system', 'system', 'sans'],
  ['literata', 'literata', 'serif'],
  ['geist-mono', 'geist-mono', 'mono'],
])('migrates saved font %s to the licensed family %s', (previous, family, type) => {
  const migrated = appearanceProfileSchema.parse(
    migrateAppearanceProfile({
      sendKey: 'ctrl-enter',
      appearance: { fontFamily: previous, fontType: 'sans', fontSize: 19, highContrast: true },
    }),
  );
  expect(migrated).toMatchObject({
    sendKey: 'ctrl-enter',
    appearance: { fontFamily: family, fontType: type, fontSize: 19, highContrast: true },
  });
});
it('offers named fonts by type and persists custom reading spacing', async () => {
  const { user } = renderWorkspace(createUiServices(), '/settings');
  await user.click(await screen.findByRole('combobox', { name: 'Font type' }));
  await user.click(screen.getByRole('option', { name: 'Serif' }));
  await user.click(screen.getByRole('combobox', { name: 'Font family' }));
  expect(screen.queryByRole('option', { name: 'Inter' })).not.toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Geist Mono' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('option', { name: 'Literata' }));
  await user.click(screen.getByRole('button', { name: /^Adjust Line height,/ }));
  for (let step = 0; step < 6; step++)
    await user.click(screen.getByRole('button', { name: 'Increase line height' }));
  await user.click(screen.getByRole('button', { name: /^Adjust Letter spacing,/ }));
  for (let step = 0; step < 6; step++)
    await user.click(screen.getByRole('button', { name: 'Increase letter spacing' }));
  const saved = JSON.parse(localStorage.getItem(appearanceStorageKey('test-user')) ?? '{}');
  expect(saved).toMatchObject({
    appearance: { fontType: 'serif', fontFamily: 'literata', readingSpacing: 'custom' },
  });
  expect(saved.appearance.lineHeight).toBeCloseTo(1.9, 5);
  expect(saved.appearance.letterSpacing).toBeCloseTo(0.03, 5);
});
