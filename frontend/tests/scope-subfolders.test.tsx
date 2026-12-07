import { beforeEach, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { AppServices } from '../src/services/ServicesProvider';
import type { Folder } from '../src/services/folderService';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

const folder = (id: string, name: string, path: string, parentId: string | null): Folder => ({
  id,
  name,
  path,
  parentId,
  items: 1,
});

it('ranks a branch by descendant recency and shows a flat path for subfolders', async () => {
  const main = folder(
    '11111111-1111-4111-8111-111111111111',
    'test-documents',
    'test-documents',
    null,
  );
  const child = folder(
    '22222222-2222-4222-8222-222222222222',
    'sub test',
    'test-documents › sub test',
    main.id,
  );
  const other = folder('33333333-3333-4333-8333-333333333333', 'Finance', 'Finance', null);
  const services = {
    ...createUiServices(),
    folders: {
      list: async () => [
        { ...child, updatedAt: '2026-11-23T12:00:00Z' },
        { ...other, updatedAt: '2026-11-21T12:00:00Z' },
        main,
      ],
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
      ensurePath: vi.fn(),
      move: vi.fn(),
    },
  } as unknown as AppServices;
  const { user } = renderWorkspace(services);
  await user.type(await screen.findByLabelText('Your question'), '@');
  const list = await screen.findByRole('listbox', { name: 'Folders and plugins to search' });
  const names = (await within(list).findAllByRole('option')).map((option) => option.textContent);
  expect(names.slice(0, 3)).toEqual(['sub testtest-documents', 'test-documents', 'Finance']);
  await user.click(within(list).getByText('sub test'));
  expect(screen.getByRole('group', { name: 'Question tags' })).toHaveTextContent(
    'sub testtest-documents',
  );
});
