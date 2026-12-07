import { beforeEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { appearanceSchema } from '../src/domain/appearance';
import { appearanceStorageKey } from '../src/app/ThemeProvider';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('defaults legacy profiles to 22px and rejects invalid icon sizes', () => {
  expect(appearanceSchema.parse({ fontSize: 18 }).iconSize).toBe(22);
  for (const size of [16, 20, 28])
    expect(appearanceSchema.safeParse({ iconSize: size }).success).toBe(true);
  for (const size of [0, 15, 29, 20.5, Infinity, '24'])
    expect(appearanceSchema.safeParse({ iconSize: size }).success).toBe(false);
});

it('persists icon size, restores it after remount and resets only layout preferences', async () => {
  const services = createUiServices();
  const view = renderWorkspace(services, '/settings');
  const adjust = await screen.findByRole('button', { name: /^Adjust Icon size,/ });
  expect(adjust).toHaveTextContent('22 px');
  await view.user.click(adjust);
  for (let step = 0; step < 5; step++)
    await view.user.click(screen.getByRole('button', { name: 'Increase icon size' }));
  expect(document.documentElement.style.getPropertyValue('--icon-size')).toBe('27px');
  expect(JSON.parse(localStorage.getItem(appearanceStorageKey('test-user')) ?? '{}')).toMatchObject(
    { appearance: { iconSize: 27 } },
  );
  view.unmount();
  expect(document.documentElement.style.getPropertyValue('--icon-size')).toBe('');
  const restored = renderWorkspace(services, '/settings');
  expect(await screen.findByRole('button', { name: /^Adjust Icon size,/ })).toHaveTextContent(
    '27 px',
  );
  await restored.user.click(screen.getByRole('button', { name: 'Reset Layout & reading' }));
  expect(screen.getByRole('button', { name: /^Adjust Icon size,/ })).toHaveTextContent('22 px');
  expect(document.documentElement.style.getPropertyValue('--icon-size')).toBe('22px');
});

it('changes icon size through a keyboard slash command without submitting a query', async () => {
  const services = createUiServices();
  const query = vi.spyOn(services.knowledge, 'query');
  const { user } = renderWorkspace(services);
  const draft = await screen.findByLabelText('Your question');
  await user.type(draft, '/iconsize');
  await user.keyboard('{Enter}');
  // Focus moves to the stepper, which cannot go past its limits (16 to 28 px).
  const adjust = screen.getByRole('button', { name: /^Adjust Icon size,/ });
  expect(adjust).toHaveFocus();
  await user.click(adjust);
  for (let step = 0; step < 4; step++)
    await user.click(screen.getByRole('button', { name: 'Increase icon size' }));
  expect(document.documentElement.style.getPropertyValue('--icon-size')).toBe('26px');
  for (let step = 0; step < 2; step++)
    await user.click(screen.getByRole('button', { name: 'Increase icon size' }));
  expect(screen.getByRole('button', { name: 'Increase icon size' })).toBeDisabled();
  expect(document.documentElement.style.getPropertyValue('--icon-size')).toBe('28px');
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(draft).toHaveValue('');
  expect(draft).toHaveFocus();
  expect(query).not.toHaveBeenCalled();
});
