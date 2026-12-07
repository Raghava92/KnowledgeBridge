import { beforeEach, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import {
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';
beforeEach(prepareWorkspace);
it('shows each project/team once in grouped roster rather than repeated person columns', async () => {
  const services = createUiServices('ADMIN');
  vi.spyOn(services.knowledge, 'list').mockResolvedValue([
    {
      ...documentFixture,
      entities: [{ kind: 'person', name: 'Jordan', teams: ['Astra'], projects: ['GPT'] }],
    },
  ]);
  const { user } = renderWorkspace(services, '/knowledge');
  await user.click(await screen.findByRole('button', { name: 'Entities for Migration decision' }));
  expect(screen.getAllByText('Astra', { exact: true })).toHaveLength(1);
  expect(screen.getAllByText('GPT', { exact: true })).toHaveLength(1);
  expect(screen.queryByRole('columnheader', { name: /^Teams$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: /^Projects$/ })).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Projects 1' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Teams 1' })).toBeVisible();
});
