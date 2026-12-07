import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import { ServicesProvider } from '../src/services/ServicesProvider';
import type { AppServices } from '../src/services/ServicesProvider';
import { createSpringServices } from '../src/services/springTransports';
import { excludeFolderTrees, foldersByParent } from '../src/services/folderService';
import type { Folder, FolderInput } from '../src/services/folderService';
import type { TrashedPlugin } from '../src/services/pluginService';
import { ServiceError } from '../src/services/errors';
import { FolderDestinationDialog } from '../src/features/knowledge/FolderDestinationDialog';
import { KnowledgeBulkActions, MoveDialog } from '../src/features/knowledge/FolderBrowser';
import { startPivotTabs } from '../src/app/pivot';

beforeEach(prepareWorkspace);
const engineering: Folder = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Engineering',
  path: 'Engineering',
  parentId: null,
  items: 2,
};
const policies: Folder = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Policies',
  path: 'Engineering/Policies',
  parentId: engineering.id,
  items: 0,
};
const operations: Folder = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Operations',
  path: 'Operations',
  parentId: null,
  items: 0,
};

function folderServices() {
  const services = createUiServices('ADMIN');
  const create = vi.fn(async (input: FolderInput): Promise<Folder> => ({
    id: '44444444-4444-4444-8444-444444444444',
    name: input.name,
    path: 'Engineering/' + input.name,
    parentId: input.parentId ?? null,
    items: 0,
  }));
  services.folders = {
    list: async () => [engineering, policies, operations],
    create,
    update: vi.fn(async () => engineering),
    remove: vi.fn(async () => {}),
    ensurePath: vi.fn(async () => engineering),
    move: vi.fn(async () => 2),
  };
  return { services, create };
}
function wrap(services: AppServices, content: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ServicesProvider services={services}>
        <MemoryRouter>{content}</MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  );
}

describe('folder destination browser', () => {
  it('uses the browser for a single item and resets the destination for the next item', async () => {
    const { services } = folderServices();
    function Harness() {
      const [item, setItem] = useState<{ id: string; title: string; folderId: string } | null>({
        id: 'first',
        title: 'First file',
        folderId: engineering.id,
      });
      return (
        <>
          <MoveDialog
            item={item}
            folders={[engineering, policies, operations]}
            onClose={() => setItem(null)}
            onMoved={() => setItem(null)}
          />
          <button
            onClick={() => setItem({ id: 'second', title: 'Second file', folderId: operations.id })}
          >
            Open second move
          </button>
        </>
      );
    }
    wrap(services, <Harness />);
    const user = userEvent.setup();
    const dialog = screen.getByRole('dialog', { name: 'Move to folder' });
    expect(within(dialog).getByRole('button', { name: /^Move$/ })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'All folders' }));
    await user.click(within(dialog).getByRole('button', { name: 'Choose folder Operations' }));
    await user.click(within(dialog).getByRole('button', { name: /^Move$/ }));
    await waitFor(() =>
      expect(services.folders!.move).toHaveBeenCalledWith(['first'], operations.id),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Open second move' }));
    const next = screen.getByRole('dialog', { name: 'Move to folder' });
    expect(within(next).getByText('Operations', { selector: 'strong' })).toBeVisible();
    expect(within(next).getByRole('button', { name: /^Move$/ })).toBeDisabled();
  });
  it('searches, navigates and creates a subfolder as the selected destination without moving prematurely', async () => {
    const { services, create } = folderServices();
    const move = vi.fn();
    const refresh = vi.fn(async () => {});
    function Harness() {
      const [value, setValue] = useState<string | null>(null);
      return (
        <FolderDestinationDialog
          open
          title="Move two items"
          folders={[engineering, policies, operations]}
          value={value}
          onChange={setValue}
          onClose={vi.fn()}
          onMove={() => move(value)}
          onCreated={refresh}
          busy={false}
          error={null}
        />
      );
    }
    wrap(services, <Harness />);
    const user = userEvent.setup();
    const dialog = screen.getByRole('dialog', { name: 'Move two items' });
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    await user.type(within(dialog).getByRole('searchbox'), 'Policies');
    expect(
      within(dialog).getByRole('button', { name: 'Choose folder Engineering/Policies' }),
    ).toBeVisible();
    await user.clear(within(dialog).getByRole('searchbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Choose folder Engineering' }));
    expect(
      within(dialog).getByRole('button', { name: 'Choose folder Engineering/Policies' }),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'New subfolder' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Folder name' }), 'Release notes');
    await user.click(within(dialog).getByRole('button', { name: 'Create folder' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ name: 'Release notes', parentId: engineering.id }),
    );
    expect(refresh).toHaveBeenCalledOnce();
    expect(move).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(within(dialog).getByText('Engineering/Release notes')).toBeVisible(),
    );
    await user.click(within(dialog).getByRole('button', { name: /^Move$/ }));
    expect(move).toHaveBeenCalledWith('44444444-4444-4444-8444-444444444444');
  });

  it('never offers the selected folder or any descendant as a destination', async () => {
    const { services } = folderServices();
    wrap(
      services,
      <KnowledgeBulkActions
        items={[]}
        folderIds={[engineering.id]}
        folders={[policies, engineering, operations]}
        busy={false}
        onDone={vi.fn()}
        onClear={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Move to folder' }));
    const dialog = screen.getByRole('dialog', { name: 'Move 1 folder' });
    await user.click(within(dialog).getByRole('button', { name: 'All folders' }));
    expect(
      within(dialog).queryByRole('button', { name: 'Choose folder Engineering' }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Choose folder Engineering/Policies' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Choose folder Operations' })).toBeVisible();
  });
});

it('groups siblings without copying input arrays and excludes large cyclic trees safely', () => {
  const folders = Array.from({ length: 6000 }, (_, index): Folder => ({
    id: 'node-' + index,
    name: 'Folder ' + index,
    path: 'Folder ' + index,
    parentId: index ? 'node-' + (index - 1) : 'node-5999',
    items: 0,
  }));
  expect(excludeFolderTrees([...folders].reverse(), ['node-0'])).toEqual([]);
  const grouped = foldersByParent([engineering, policies, operations]);
  expect(grouped.get('')?.map((folder) => folder.id)).toEqual([engineering.id, operations.id]);
  expect(grouped.get(engineering.id)).toEqual([policies]);
  expect(engineering.parentId).toBeNull();
});

function pluginServices(fail = false) {
  const services = createUiServices('ADMIN');
  const backend = createSpringServices();
  const base = backend.plugins;
  if (!base) throw new Error('Plugin adapter required');
  let entries: TrashedPlugin[] = ['Alpha', 'Beta', 'Gamma'].map((name, index) => ({
    key: 'p' + index,
    name,
    custom: true,
    trashedAt: '2026-11-25T10:00:00Z',
  }));
  const restore = vi.fn(async (key: string) => {
    entries = entries.filter((plugin) => plugin.key !== key);
    return { key, name: key, custom: true, enabled: false, active: 'api' as const };
  });
  const remove = vi.fn(async (key: string) => {
    if (fail && key === 'p1') throw new ServiceError('server', 'Deletion refused.');
    entries = entries.filter((plugin) => plugin.key !== key);
  });
  services.plugins = {
    ...base,
    custom: async () => [],
    trashed: async () => [...entries],
    restore,
    remove,
  };
  const integrationList = vi.fn(async () => []);
  if (backend.integrations)
    services.integrations = { ...backend.integrations, list: integrationList };
  return { services, restore, remove, integrationList };
}

describe('full Plugins Trash page', () => {
  it('restores several selected plugins and requires DELETE for Clear all', async () => {
    const { services, restore, remove, integrationList } = pluginServices();
    const { user } = renderWorkspace(services, '/plugins/trash');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Plugins in Trash' }),
    ).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(integrationList).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('checkbox', { name: 'Select Alpha' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Beta' }));
    await user.click(screen.getByRole('button', { name: 'Restore selected' }));
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('checkbox', { name: 'Select Alpha' })).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    const confirm = screen.getByRole('dialog', { name: 'Empty Trash?' });
    expect(within(confirm).getByRole('button', { name: 'Delete permanently' })).toBeDisabled();
    expect(remove).not.toHaveBeenCalled();
    await user.type(
      within(confirm).getByRole('textbox', { name: 'Type DELETE to confirm' }),
      'DELETE',
    );
    await user.click(within(confirm).getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('p2'));
    expect(await screen.findByText('Trash is empty.')).toBeVisible();
    expect(integrationList).not.toHaveBeenCalled();
  });

  it('refreshes partial deletion results and stops after the first failed item', async () => {
    const { services, remove } = pluginServices(true);
    const { user } = renderWorkspace(services, '/plugins/trash');
    await user.click(await screen.findByRole('checkbox', { name: 'Select all in Trash' }));
    await user.click(screen.getByRole('button', { name: 'Delete selected' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete selected items?' });
    await user.type(
      within(confirm).getByRole('textbox', { name: 'Type DELETE to confirm' }),
      'DELETE',
    );
    await user.click(within(confirm).getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('checkbox', { name: 'Select Alpha' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('checkbox', { name: 'Select Beta' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Gamma' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Deletion refused.');
  });
});

it('places Access actions in the page header and preserves Add person behavior', async () => {
  const services = createUiServices('ADMIN');
  const base = createSpringServices().access;
  if (!base) throw new Error('Access adapter required');
  services.access = {
    ...base,
    users: async () => [],
    groups: async () => [],
    capabilities: async () => ({ groupProvisioning: true }),
  };
  const { user } = renderWorkspace(services, '/access');
  const add = await screen.findByRole('button', { name: 'Add person' });
  expect(add.closest('.page-header')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'Trash' }).closest('.page-header')).not.toBeNull();
  await user.click(add);
  expect(screen.getByRole('dialog', { name: 'Add person' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Close dialog' }));
  await user.click(screen.getByRole('button', { name: 'Groups' }));
  expect(
    (await screen.findByRole('button', { name: 'Add group' })).closest('.page-header'),
  ).not.toBeNull();
});

it('keeps only one pivot feedback timer per bar and clears it on disposal', () => {
  vi.useFakeTimers();
  const bar = document.createElement('nav');
  bar.className = 'pivot-tabs';
  const button = document.createElement('button');
  button.setAttribute('aria-pressed', 'true');
  bar.append(button);
  document.body.append(bar);
  Object.defineProperty(bar, 'clientWidth', { value: 100, configurable: true });
  Object.defineProperty(bar, 'scrollWidth', { value: 400, configurable: true });
  Object.defineProperty(button, 'offsetLeft', { value: 240, configurable: true });
  Object.defineProperty(button, 'offsetWidth', { value: 80, configurable: true });
  const stop = startPivotTabs();
  try {
    vi.advanceTimersByTime(30);
    expect(button.offsetLeft).toBeGreaterThanOrEqual(bar.scrollLeft);
    expect(button.offsetLeft + button.offsetWidth).toBeLessThanOrEqual(
      bar.scrollLeft + bar.clientWidth,
    );
    for (let index = 0; index < 20; index++)
      button.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    stop();
    bar.remove();
    vi.useRealTimers();
  }
});
