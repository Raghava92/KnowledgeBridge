import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KnowledgeBulkActions } from '../src/features/knowledge/FolderBrowser';
import { ServicesProvider } from '../src/services/ServicesProvider';
import type { AppServices } from '../src/services/ServicesProvider';
import type { Folder } from '../src/services/folderService';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

const folder = (id: string, name: string): Folder => ({
  id,
  name,
  path: name,
  items: 1,
  parentId: null,
});
const hr = folder('11111111-1111-4111-8111-111111111111', 'HR');
const people = folder('22222222-2222-4222-8222-222222222222', 'People');
const policies = folder('33333333-3333-4333-8333-333333333333', 'Policies');

function renderDock(
  services: AppServices,
  props: Partial<Parameters<typeof KnowledgeBulkActions>[0]>,
) {
  const onDone = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ServicesProvider services={services}>
        <MemoryRouter>
          <KnowledgeBulkActions
            items={[]}
            folderIds={[]}
            folders={[hr, people, policies]}
            busy={false}
            onDone={onDone}
            onClear={vi.fn()}
            {...props}
          />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return onDone;
}

describe('selection dock', () => {
  it('shows icon actions with tooltips and merges every ticked folder into the chosen one', async () => {
    const user = userEvent.setup();
    const merge = vi.fn(async () => policies);
    const services = {
      ...createUiServices('ADMIN'),
      folders: {
        list: async () => [hr, people, policies],
        create: vi.fn(),
        update: vi.fn(),
        remove: vi.fn(),
        ensurePath: vi.fn(),
        move: vi.fn(),
        merge,
      },
    } as unknown as AppServices;
    const onDone = renderDock(services, { folderIds: [hr.id, people.id] });
    const dock = screen.getByRole('toolbar', { name: 'Actions for the selected knowledge' });
    expect(within(dock).getByText('2 folders')).toBeVisible();
    await user.hover(within(dock).getByRole('button', { name: 'Merge into another folder' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Merge into…');
    await user.click(within(dock).getByRole('button', { name: 'Merge into another folder' }));
    const browser = screen.getByRole('dialog', { name: 'Merge 2 folders into…' });
    expect(within(browser).queryByRole('combobox')).not.toBeInTheDocument();
    await user.type(within(browser).getByRole('searchbox'), 'Policies');
    await user.click(within(browser).getByRole('button', { name: 'Choose folder Policies' }));
    await user.click(screen.getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(merge).toHaveBeenCalledTimes(2));
    expect(merge).toHaveBeenCalledWith(hr.id, policies.id);
    expect(merge).toHaveBeenCalledWith(people.id, policies.id);
    expect(onDone).toHaveBeenCalledWith(expect.stringContaining('merged into Policies'));
  });

  it('offers Edit for one ticked item and no Merge when items are ticked', () => {
    renderDock(createUiServices('ADMIN'), { items: [{ id: 'doc-1', title: 'Leave policy' }] });
    expect(screen.getByRole('link', { name: 'Edit Leave policy' })).toHaveAttribute(
      'href',
      '/knowledge/doc-1/edit',
    );
    expect(
      screen.queryByRole('button', { name: 'Merge into another folder' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeVisible();
  });
});

it('lists Edit before Details in a folder and opens the edit form', async () => {
  prepareWorkspace();
  const services: AppServices = {
    ...createUiServices('ADMIN'),
    folders: {
      list: async () => [hr],
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      ensurePath: vi.fn(),
      move: vi.fn(),
    },
  };
  const { user } = renderWorkspace(services, '/knowledge/folders/' + hr.id);
  await user.click(await screen.findByRole('button', { name: 'Actions for ' + hr.name }));
  const actions = screen.getByRole('menu', { name: 'Actions for ' + hr.name });
  const items = within(actions).getAllByRole('menuitem');
  expect(items.slice(0, 2).map((item) => item.textContent)).toEqual(['Edit', 'Details']);
  await user.click(within(actions).getByRole('menuitem', { name: /^Edit$/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Edit folder' });
  expect(within(dialog).getByRole('textbox', { name: /^Name$/ })).toHaveValue('HR');
});
