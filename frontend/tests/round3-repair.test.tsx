import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ServicesProvider } from '../src/services/ServicesProvider';
import { createDemoServices } from '../src/mocks/services';
import type { Folder } from '../src/services/folderService';
import { FolderSelect } from '../src/features/knowledge/folders';
import { MoveFolderDialog, MergeFolderDialog } from '../src/features/knowledge/FolderBrowser';
import { NoteMarks } from '../src/components/ui/NoteMarks';

const root: Folder = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Academic Writing',
  path: 'Academic Writing',
  items: 2,
  parentId: null,
};
const child: Folder = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Guidelines',
  path: 'Academic Writing/Guidelines',
  items: 1,
  parentId: root.id,
};
const target: Folder = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Research',
  path: 'Research',
  items: 0,
  parentId: null,
};
function fixture() {
  const services = createDemoServices();
  services.folders = {
    list: vi.fn(async () => [root, child, target]),
    create: vi.fn(async () => target),
    update: vi.fn(async (_id, input) => ({ ...root, ...input })),
    merge: vi.fn(async () => target),
    remove: vi.fn(async () => {}),
    ensurePath: vi.fn(async () => target),
    move: vi.fn(async (ids) => ids.length),
  };
  return services;
}
function wrap(services: ReturnType<typeof fixture>, child: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })
      }
    >
      <ServicesProvider services={services}>{child}</ServicesProvider>
    </QueryClientProvider>,
  );
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('Save folder uses any-order/typo search and Cancel keeps the previous destination', async () => {
  const services = fixture();
  const change = vi.fn();
  function Harness() {
    const [value, setValue] = useState<string | null>(null);
    return (
      <FolderSelect
        label="Save in folder"
        folders={[root, child, target]}
        value={value}
        onChange={(value) => {
          change(value);
          setValue(value);
        }}
      />
    );
  }
  wrap(services, <Harness />);
  const user = userEvent.setup();
  const trigger = screen.getByRole('button', { name: 'Save in folder' });
  expect(trigger).toHaveTextContent('Top level (no folder)');
  await user.click(trigger);
  let browser = screen.getByRole('dialog', { name: 'Save in folder' });
  await user.type(within(browser).getByRole('searchbox'), 'guidlines writing');
  await user.click(
    within(browser).getByRole('button', { name: 'Choose folder Academic Writing/Guidelines' }),
  );
  await user.click(within(browser).getByRole('button', { name: /^Cancel$/ }));
  expect(change).not.toHaveBeenCalled();
  expect(trigger).toHaveTextContent('Top level (no folder)');
  await user.click(trigger);
  browser = screen.getByRole('dialog', { name: 'Save in folder' });
  await user.type(within(browser).getByRole('searchbox'), 'writing guidelines');
  await user.click(
    within(browser).getByRole('button', { name: 'Choose folder Academic Writing/Guidelines' }),
  );
  await user.click(within(browser).getByRole('button', { name: 'Use folder' }));
  expect(change).toHaveBeenCalledWith(child.id);
  expect(services.folders!.move).not.toHaveBeenCalled();
});

it('folder Move preserves metadata, excludes descendants and performs only an explicit update', async () => {
  const services = fixture();
  const moved = vi.fn();
  wrap(
    services,
    <MoveFolderDialog
      folder={root}
      folders={[root, child, target]}
      onClose={vi.fn()}
      onMoved={moved}
    />,
  );
  const user = userEvent.setup();
  const dialog = screen.getByRole('dialog', { name: 'Move Academic Writing' });
  expect(within(dialog).queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
  expect(
    within(dialog).queryByRole('button', { name: 'Choose folder Academic Writing/Guidelines' }),
  ).not.toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: /^Move$/ })).toBeDisabled();
  await user.click(within(dialog).getByRole('button', { name: 'Choose folder Research' }));
  expect(services.folders!.update).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole('button', { name: /^Move$/ }));
  await waitFor(() =>
    expect(services.folders!.update).toHaveBeenCalledWith(root.id, {
      name: root.name,
      description: '',
      entities: [],
      parentId: target.id,
    }),
  );
  await waitFor(() => expect(moved).toHaveBeenCalledOnce());
});

it('creating a destination inside an upload form never submits the outer form', async () => {
  const services = fixture();
  const upload = vi.fn();
  wrap(
    services,
    <form
      onSubmit={(event) => {
        event.preventDefault();
        upload();
      }}
    >
      <FolderSelect
        label="Save in folder"
        value={null}
        onChange={vi.fn()}
        folders={[root, child, target]}
      />
    </form>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Save in folder' }));
  const browser = screen.getByRole('dialog', { name: 'Save in folder' });
  expect(browser.parentElement).toBe(document.body);
  await user.click(within(browser).getByRole('button', { name: /^New folder$/ }));
  await user.type(within(browser).getByRole('textbox', { name: 'Folder name' }), 'Release');
  await user.click(within(browser).getByRole('button', { name: 'Create folder' }));
  await waitFor(() => expect(services.folders!.create).toHaveBeenCalledOnce());
  expect(upload).not.toHaveBeenCalled();
});

it('folder Merge requires a real destination and never offers the source subtree or root', async () => {
  const services = fixture();
  wrap(
    services,
    <MergeFolderDialog
      folder={root}
      folders={[root, child, target]}
      onClose={vi.fn()}
      onMerged={vi.fn()}
    />,
  );
  const user = userEvent.setup();
  const dialog = screen.getByRole('dialog', { name: 'Merge Academic Writing into…' });
  expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
  expect(
    within(dialog).queryByRole('button', { name: 'Top level (no folder)' }),
  ).not.toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: /^Merge$/ })).toBeDisabled();
  await user.type(within(dialog).getByRole('searchbox'), 'research');
  await user.click(within(dialog).getByRole('button', { name: 'Choose folder Research' }));
  expect(services.folders!.merge).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole('button', { name: /^Merge$/ }));
  await waitFor(() => expect(services.folders!.merge).toHaveBeenCalledWith(root.id, target.id));
});

it('unrelated overlays do not rescan saved highlights; changed/removed marked content does', async () => {
  vi.useFakeTimers();
  const registry = { delete: vi.fn(), set: vi.fn() };
  vi.stubGlobal('CSS', { highlights: registry });
  vi.stubGlobal('Highlight', class {});
  const scan = vi.spyOn(document, 'querySelectorAll');
  const { unmount } = render(<NoteMarks />);
  await vi.runOnlyPendingTimersAsync();
  const scans = () => scan.mock.calls.filter(([selector]) => selector === '[data-marks]').length;
  const initial = scans();
  const overlay = document.createElement('div');
  overlay.textContent = 'Unrelated menu';
  document.body.append(overlay);
  await Promise.resolve();
  await vi.runOnlyPendingTimersAsync();
  expect(scans()).toBe(initial);
  const marked = document.createElement('div');
  marked.dataset.marks = JSON.stringify(['Saved phrase']);
  marked.textContent = 'Saved phrase';
  document.body.append(marked);
  await Promise.resolve();
  await vi.runOnlyPendingTimersAsync();
  expect(scans()).toBe(initial + 1);
  expect(registry.set).toHaveBeenCalledOnce();
  marked.remove();
  await Promise.resolve();
  await vi.runOnlyPendingTimersAsync();
  expect(scans()).toBe(initial + 2);
  overlay.remove();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
