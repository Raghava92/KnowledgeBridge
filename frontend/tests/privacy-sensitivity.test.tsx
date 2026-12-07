import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { levelsByFolder, folderLevel } from '../src/features/privacy/SensitivityBrowser';
import type { PolicyDocument, PolicyModel } from '../src/domain/privacy';
import type { Folder } from '../src/services/folderService';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

beforeEach(prepareWorkspace);

const HR = '11111111-1111-4111-8111-111111111111';
const POLICIES = '22222222-2222-4222-8222-222222222222';
const folders: Folder[] = [
  { id: HR, parentId: null, name: 'HR', path: 'HR', items: 1 },
  { id: POLICIES, parentId: HR, name: 'Policies', path: 'HR/Policies', items: 1 },
];
const documents: PolicyDocument[] = [
  {
    id: 'a1111111-1111-4111-8111-111111111111',
    title: 'Handbook',
    groupId: 'kb-all',
    classification: 'public',
    folderId: null,
  },
  {
    id: 'b1111111-1111-4111-8111-111111111111',
    title: 'Leave policy',
    groupId: 'hr-team',
    classification: 'internal',
    folderId: HR,
  },
  {
    id: 'c1111111-1111-4111-8111-111111111111',
    title: 'Salary bands',
    groupId: 'hr-team',
    classification: 'confidential',
    folderId: POLICIES,
  },
];
const models: PolicyModel[] = [
  {
    id: 'd1111111-1111-4111-8111-111111111111',
    name: 'Gemini',
    hosting: 'api',
    zeroRetention: false,
  },
  {
    id: 'e1111111-1111-4111-8111-111111111111',
    name: 'Llama',
    hosting: 'local',
    zeroRetention: false,
  },
];

function withPrivacy() {
  const services = createUiServices('ADMIN');
  const privacy = {
    documents: vi.fn(async () => documents),
    setDocument: vi.fn(async () => undefined),
    setFolder: vi.fn(async () => 1),
    models: vi.fn(async () => models),
    setModel: vi.fn(async () => undefined),
    people: vi.fn(async () => []),
    exportPerson: vi.fn(async () => '{}'),
    erasePerson: vi.fn(async () => ({})),
  };
  services.privacy = privacy;
  services.folders = { list: vi.fn(async () => folders) } as unknown as NonNullable<
    typeof services.folders
  >;
  return { services, privacy };
}

describe('folder levels', () => {
  it('counts every item under each folder, its subfolders included', () => {
    const counts = levelsByFolder(folders, documents);
    expect(counts.get(HR)).toEqual({ public: 0, internal: 1, confidential: 1, restricted: 0 });
    expect(counts.get(POLICIES)).toEqual({
      public: 0,
      internal: 0,
      confidential: 1,
      restricted: 0,
    });
    expect(folderLevel(counts.get(HR))).toBe('mixed');
    expect(folderLevel(counts.get(POLICIES))).toBe('confidential');
    expect(folderLevel(undefined)).toBe('empty');
  });

  it('ignores a folder it does not know and survives a loop in the parents', () => {
    const looped: Folder[] = [
      { id: HR, parentId: POLICIES, name: 'HR', path: 'HR', items: 0 },
      { id: POLICIES, parentId: HR, name: 'Policies', path: 'Policies', items: 0 },
    ];
    const counts = levelsByFolder(looped, [
      { ...documents[2]!, folderId: POLICIES },
      { ...documents[0]!, folderId: '99999999-9999-4999-8999-999999999999' },
    ]);
    expect(counts.get(HR)?.confidential).toBe(1);
    expect(counts.get(POLICIES)?.confidential).toBe(1);
    expect(counts.size).toBe(2);
  });
});

describe('Privacy › Sensitivity', () => {
  it('shows folders like the Knowledge page, then the items outside them, each with a level and an actions menu', async () => {
    const { services, privacy } = withPrivacy();
    const { user } = renderWorkspace(services, '/knowledge?tab=privacy');

    const tiles = await screen.findByRole('region', { name: 'Folders' });
    const hr = within(tiles).getByRole('button', { name: /^HR/ });
    expect(hr).toHaveTextContent('2 items');
    expect(hr).toHaveTextContent('Mixed');
    const outside = screen.getByRole('region', { name: 'Items outside folders' });
    const handbook = within(outside).getByRole('row', { name: /Handbook/ });
    expect(handbook).toHaveTextContent('Public');

    await user.click(within(handbook).getByRole('button', { name: 'Sensitivity of Handbook' }));
    expect(screen.getByRole('menuitem', { name: 'Set to Public' })).toBeDisabled();
    await user.click(screen.getByRole('menuitem', { name: 'Set to Restricted' }));
    expect(privacy.setDocument).toHaveBeenCalledWith(documents[0]!.id, 'restricted');
    expect(await screen.findByText(/Handbook is now Restricted/)).toBeVisible();
  });

  it('opens a folder inside the tab and sets a level on everything in it after a confirmation', async () => {
    const { services, privacy } = withPrivacy();
    const { user } = renderWorkspace(services, '/knowledge?tab=privacy');

    await user.click(await screen.findByRole('button', { name: /^HR/ }));
    expect(screen.getByRole('heading', { name: 'Items in HR' })).toBeVisible();
    expect(screen.getByRole('row', { name: /Leave policy/ })).toBeVisible();
    expect(screen.queryByRole('row', { name: /Handbook/ })).not.toBeInTheDocument();
    const path = screen.getByRole('navigation', { name: 'Folder path' });
    expect(within(path).getByText('HR')).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('button', { name: 'Sensitivity of folder Policies' }));
    await user.click(screen.getByRole('menuitem', { name: 'Set to Restricted' }));
    expect(
      screen.getByText('Set the 1 item in Policies and its subfolders to Restricted?'),
    ).toBeVisible();
    expect(privacy.setFolder).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Set to Restricted' }));
    expect(privacy.setFolder).toHaveBeenCalledWith(POLICIES, 'restricted');
    expect(await screen.findByText(/1 item in Policies is now Restricted/)).toBeVisible();

    await user.click(within(path).getByRole('button', { name: 'All knowledge' }));
    expect(await screen.findByRole('row', { name: /Handbook/ })).toBeVisible();
  });

  it('searches folders and items anywhere, with the folder path of each item', async () => {
    const { services } = withPrivacy();
    const { user } = renderWorkspace(services, '/knowledge?tab=privacy');

    await user.type(await screen.findByLabelText('Search knowledge'), 'salary');
    const row = await screen.findByRole('row', { name: /Salary bands/ });
    expect(row).toHaveTextContent('HR/Policies');
    expect(row).toHaveTextContent('Confidential');
    expect(screen.queryByRole('row', { name: /Handbook/ })).not.toBeInTheDocument();
  });
});

describe('Privacy › Models', () => {
  it('says in one word what each model may read, and the word follows the switch', async () => {
    const { services, privacy } = withPrivacy();
    const { user } = renderWorkspace(services, '/knowledge?tab=privacy');

    await user.click(await screen.findByRole('button', { name: 'Models' }));
    expect(
      await screen.findByRole('status', { name: /^Restricted\. Reads Public and Internal/ }),
    ).toBeVisible();
    expect(
      screen.getByRole('status', { name: /^Unrestricted\. Reads all knowledge/ }),
    ).toBeVisible();

    privacy.models.mockResolvedValue([{ ...models[0]!, zeroRetention: true }, models[1]!]);
    await user.click(screen.getByRole('switch', { name: 'Zero data retention' }));
    expect(privacy.setModel).toHaveBeenCalledWith(models[0]!.id, true);
    await waitFor(() =>
      expect(
        screen.getByRole('status', { name: /^Allowed\. Reads Public, Internal and Confidential/ }),
      ).toBeVisible(),
    );
  });
});
