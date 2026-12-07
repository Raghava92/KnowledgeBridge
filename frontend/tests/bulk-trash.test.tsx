import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { createDemoLibrary } from '../src/services/libraryService';
import {
  createUiServices as baseServices,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(() => {
  prepareWorkspace();
  window.localStorage.clear();
});

async function trashedNotebook(titles: string[]) {
  const services = baseServices('USER');
  services.library = createDemoLibrary(() => 'test-user');
  for (const title of titles) {
    const item = await services.library.add({ kind: 'note', title, body: title, content: '' });
    await services.library.remove(item.id);
  }
  const view = renderWorkspace(services);
  await view.user.click(await screen.findByRole('link', { name: 'Collections' }));
  await view.user.click(await screen.findByRole('button', { name: 'Notebook' }));
  await view.user.click(await screen.findByRole('button', { name: 'Trash' }));
  await screen.findByText('Alpha plan');
  return { ...view, services };
}

describe('Trash: tick several items', () => {
  it('restores only the ticked notes and leaves the rest in Trash', async () => {
    const { user, services } = await trashedNotebook(['Alpha plan', 'Beta plan', 'Gamma plan']);
    const restore = screen.getByRole('button', { name: 'Restore selected' });
    const deleteSelected = screen.getByRole('button', { name: 'Delete selected' });
    expect(restore).toBeDisabled();
    expect(deleteSelected).toBeDisabled();
    expect(screen.getByText('Select all')).toBeVisible();
    await user.click(screen.getByRole('checkbox', { name: 'Select Alpha plan' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Gamma plan' }));
    expect(screen.getByText('2 selected')).toBeVisible();
    await user.click(restore);
    await waitFor(async () =>
      expect((await services.library!.list('note')).map((item) => item.title).sort()).toEqual([
        'Alpha plan',
        'Gamma plan',
      ]),
    );
    expect(
      (await services.library!.list('note', undefined, true)).map((item) => item.title),
    ).toEqual(['Beta plan']);
    expect(await screen.findByText('Beta plan')).toBeVisible();
    expect(screen.queryByText('Alpha plan')).toBeNull();
  });

  it('selects everything with one box and deletes the selection after a second confirmation', async () => {
    const { user, services } = await trashedNotebook(['Alpha plan', 'Beta plan']);
    await user.click(screen.getByRole('checkbox', { name: 'Select all in Trash' }));
    expect(screen.getByText('2 selected')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Delete selected' }));
    const ask = await screen.findByRole('dialog', { name: 'Delete selected items?' });
    const confirm = within(ask).getByRole('button', { name: 'Delete permanently' });
    expect(within(ask).queryByLabelText(/to confirm/)).not.toBeInTheDocument();
    expect(await services.library!.list('note', undefined, true)).toHaveLength(2);
    await user.click(confirm);
    expect(await screen.findByText('Trash is empty.')).toBeVisible();
    expect(await services.library!.list('note', undefined, true)).toHaveLength(0);
  });

  it('Clear all empties the whole Trash after asking, even with nothing ticked', async () => {
    const { user, services } = await trashedNotebook(['Alpha plan', 'Beta plan', 'Gamma plan']);
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    const ask = await screen.findByRole('dialog', { name: 'Empty Trash?' });
    expect(within(ask).getByText(/3 items will be deleted permanently/)).toBeVisible();
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(await services.library!.list('note', undefined, true)).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    const again = await screen.findByRole('dialog', { name: 'Empty Trash?' });
    await user.click(within(again).getByRole('button', { name: 'Delete permanently' }));
    expect(await screen.findByText('Trash is empty.')).toBeVisible();
    expect(await services.library!.list('note', undefined, true)).toHaveLength(0);
  });
});
