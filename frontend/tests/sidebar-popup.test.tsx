import { beforeEach, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('opens the full sidebar as a pop-up panel and closes it with Escape or a click outside', async () => {
  const { user } = renderWorkspace(createUiServices());
  await screen.findByLabelText('Your question');
  const sidebar = document.getElementById('workspace-sidebar')!;
  expect(sidebar).toHaveAttribute('data-mode', 'icons');

  await user.click(screen.getByRole('button', { name: 'Open navigation panel' }));
  expect(sidebar).toHaveAttribute('data-mode', 'expanded');
  // A click inside the panel keeps it open.
  await user.click(screen.getByRole('navigation', { name: 'Main navigation' }));
  expect(sidebar).toHaveAttribute('data-mode', 'expanded');
  await user.keyboard('{Escape}');
  expect(sidebar).toHaveAttribute('data-mode', 'icons');
  expect(await screen.findByRole('button', { name: 'Open navigation panel' })).toHaveFocus();

  await user.click(screen.getByRole('button', { name: 'Open navigation panel' }));
  await user.click(screen.getByLabelText('Your question'));
  expect(sidebar).toHaveAttribute('data-mode', 'icons');
});
