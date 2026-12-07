import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import {
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('combines knowledge status, lock and text filters and clears them without extra requests', async () => {
  const services = createUiServices('ADMIN');
  const get = vi.spyOn(services.knowledge, 'get');
  const query = vi.spyOn(services.knowledge, 'query');
  const list = vi.spyOn(services.knowledge, 'list').mockResolvedValue([
    documentFixture,
    {
      ...documentFixture,
      id: 'failed-locked',
      title: 'Locked failure',
      status: 'failed',
      hidden: true,
    },
    {
      ...documentFixture,
      id: 'failed-open',
      title: 'Open failure',
      status: 'failed',
      hidden: false,
    },
  ]);
  const { user } = renderWorkspace(services, '/knowledge');
  await screen.findByRole('link', { name: 'Locked failure' });
  await user.click(screen.getByRole('combobox', { name: 'Ingestion status' }));
  await user.click(screen.getByRole('option', { name: 'Failed' }));
  expect(screen.queryByRole('link', { name: 'Migration decision' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('combobox', { name: 'Retrieval access' }));
  await user.click(screen.getByRole('option', { name: 'Locked' }));
  expect(screen.queryByRole('link', { name: 'Open failure' })).not.toBeInTheDocument();
  expect(screen.getByText('1 of 3 sources match')).toBeVisible();
  await user.type(screen.getByRole('searchbox', { name: 'Find knowledge' }), 'no-match');
  await waitFor(() =>
    expect(screen.queryByRole('link', { name: 'Locked failure' })).not.toBeInTheDocument(),
  );
  expect(screen.getByText(/No items match these filters/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Clear filters' }));
  await screen.findByRole('link', { name: 'Migration decision' });
  expect(screen.getByRole('link', { name: 'Open failure' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Locked failure' })).toBeVisible();
  expect(list).toHaveBeenCalledTimes(1);
  expect(get).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
});

it('finds Settings control names, opens the category and preserves the saved profile', async () => {
  const { user } = renderWorkspace(createUiServices(), '/settings');
  const search = await screen.findByRole('searchbox', { name: 'Search settings' });
  const stored = localStorage.getItem('knowledgebridge.appearance.v1.test-user');
  await user.type(search, 'font weight');
  const region = screen.getByRole('region', { name: 'Settings options' });
  const result = within(region).getByRole('button', { name: /Appearance.*Font weight/ });
  expect(screen.getByText('1 matching category')).toBeVisible();
  await user.click(result);
  expect(search).toHaveValue('');
  // Focus moves into the opened category (to the matching field where it can be measured) after one frame.
  await waitFor(() => expect(region.contains(document.activeElement)).toBe(true));
  expect(screen.getByRole('button', { name: /^Adjust Font weight,/ })).toBeVisible();
  expect(localStorage.getItem('knowledgebridge.appearance.v1.test-user')).toBe(stored);
  await user.type(search, 'no-match-setting');
  expect(screen.getByText(/No settings match/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Clear search settings' }));
  expect(search).toHaveFocus();
  expect(screen.getByRole('button', { name: /^Adjust Font weight,/ })).toBeVisible();
});

it('keeps category selection and deep links intact during Settings discovery', async () => {
  const { user } = renderWorkspace(createUiServices(), '/settings?section=guide');
  const search = await screen.findByRole('searchbox', { name: 'Search settings' });
  await user.click(screen.getByRole('button', { name: 'Guide' }));
  await user.type(search, 'default entity');
  expect(search).toHaveFocus();
  await user.click(
    within(screen.getByRole('region', { name: 'Settings options' })).getByRole('button', {
      name: /Preferences/,
    }),
  );
  // The result opens the category and points at the matching field.
  const params = new URLSearchParams(window.location.search);
  expect(params.get('section')).toBe('preferences');
  expect(params.get('field')).toBeTruthy();
  expect(screen.getByRole('combobox', { name: 'Default tone' })).toBeVisible();
});
