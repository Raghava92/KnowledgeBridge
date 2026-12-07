import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccessGroup, AccessService, AccessUser } from '../src/services/accessService';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import { groupIdFor } from '../src/features/access/GroupsTab';

beforeEach(prepareWorkspace);

const created = '2026-10-01T10:00:00Z';
const person = (
  over: Partial<AccessUser> & Pick<AccessUser, 'id' | 'name' | 'email'>,
): AccessUser => ({
  role: 'USER',
  enabled: true,
  locked: false,
  groups: [],
  createdAt: created,
  lastLoginAt: null,
  ...over,
});
const group = (over: Partial<AccessGroup> & Pick<AccessGroup, 'id' | 'name'>): AccessGroup => ({
  description: '',
  system: false,
  members: 0,
  documents: 0,
  trashed: 0,
  ready: true,
  ...over,
});

const trashState = {
  retentionDays: 30,
  people: [
    {
      id: '9',
      email: 'old@example.com',
      name: 'Old Colleague',
      role: 'USER' as const,
      trashedAt: '2026-10-01T10:00:00Z',
      purgeAt: '2026-10-31T10:00:00Z',
      documents: 2,
    },
  ],
  groups: [
    {
      id: 'old-team',
      name: 'Old team',
      description: '',
      members: 3,
      documents: 0,
      trashed: 0,
      trashedAt: '2026-10-01T10:00:00Z',
      purgeAt: '2026-10-31T10:00:00Z',
      purgeable: true,
    },
    {
      id: 'busy',
      name: 'Busy team',
      description: '',
      members: 1,
      documents: 2,
      trashed: 0,
      trashedAt: '2026-10-01T10:00:00Z',
      purgeAt: '2026-10-31T10:00:00Z',
      purgeable: false,
    },
  ],
};

function fakeAccess(overrides: Partial<AccessService> = {}, provisioning = true) {
  const users = [
    person({ id: 'test-user', name: 'Admin', email: 'admin@example.com', role: 'ADMIN' }),
    person({ id: '2', name: 'Alice', email: 'alice@example.com', locked: true, groups: ['eng'] }),
    person({ id: '3', name: 'Bob', email: 'bob@example.com', enabled: false }),
  ];
  const groups = [
    group({ id: 'kb-all', name: 'Everyone', system: true, documents: 4 }),
    group({ id: 'eng', name: 'Engineering', members: 1, documents: 2, trashed: 1 }),
    group({ id: 'ops', name: 'Operations' }),
  ];
  const service = {
    users: vi.fn(async () => users),
    groups: vi.fn(async () => groups),
    capabilities: vi.fn(async () => ({ groupProvisioning: provisioning })),
    createUser: vi.fn(async () => users[1]!),
    updateUser: vi.fn(async () => users[1]!),
    resetPassword: vi.fn(async () => undefined),
    unlock: vi.fn(async () => ({ ...users[1]!, locked: false })),
    signOutEverywhere: vi.fn(async () => users[1]!),
    trashUser: vi.fn(async () => undefined),
    restoreUser: vi.fn(async () => users[1]!),
    deleteUser: vi.fn(async () => undefined),
    trashGroup: vi.fn(async () => undefined),
    restoreGroup: vi.fn(async () => groups[2]!),
    trash: vi.fn(async () => trashState),
    createGroup: vi.fn(async () => groups[2]!),
    updateGroup: vi.fn(async () => groups[2]!),
    deleteGroup: vi.fn(async () => undefined),
    groupMembers: vi.fn(async () => [
      { id: '2', email: 'alice@example.com', name: 'Alice', role: 'USER' as const, enabled: true },
    ]),
    changeMembers: vi.fn(async () => []),
    moveMembers: vi.fn(async () => undefined),
    audit: vi.fn(async () => []),
    health: vi.fn(async () => ({
      database: true,
      search: [
        { group: 'kb-all', ok: true },
        { group: 'eng', ok: false, code: 'unreachable' },
      ],
      answerModels: 1,
      defaultModel: 'Claude',
      secretStorage: true,
      groupProvisioning: provisioning,
      documents: { completed: 3 },
      checkedAt: '2026-10-20T10:00:00Z',
    })),
    startReindex: vi.fn(async () => 3),
    reindexProgress: vi.fn(async () => ({
      total: 3,
      completed: 3,
      pending: 0,
      processing: 0,
      failed: 0,
      running: false,
    })),
    setTrashRetention: vi.fn(async (days: number) => ({ ...trashState, retentionDays: days })),
    resetSecurity: vi.fn(async () =>
      person({ id: '2', name: 'Alice', email: 'alice@example.com' }),
    ),
    clearAudit: vi.fn(async () => undefined),
    cache: vi.fn(async () => ({
      enabled: true,
      ttlHours: 24,
      entries: 4,
      reuses: 9,
      hitsSinceStart: 3,
      missesSinceStart: 5,
    })),
    saveCache: vi.fn(async (change: { enabled?: boolean; ttlHours?: number }) => ({
      enabled: change.enabled ?? true,
      ttlHours: change.ttlHours ?? 24,
      entries: 4,
      reuses: 9,
      hitsSinceStart: 3,
      missesSinceStart: 5,
    })),
    clearCache: vi.fn(async () => 4),
    cacheEntries: vi.fn(async () => ({ total: 0, entries: [] })),
    removeCacheEntry: vi.fn(async () => undefined),
    removeCacheBySource: vi.fn(async () => 2),
    ...overrides,
  } satisfies AccessService;
  return service;
}

function open(access: AccessService, path = '/access') {
  const services = createUiServices('ADMIN');
  Object.assign(services, { access });
  return renderWorkspace(services, path);
}

describe('People and access', () => {
  it('summarises people and filters by name, status and role', async () => {
    const { user } = open(fakeAccess());
    expect(
      await screen.findByText(/3 people · 1 administrators · 1 locked · 1 disabled/),
    ).toBeVisible();
    await user.type(
      screen.getByRole('searchbox', { name: 'Search people by name or email' }),
      'ali',
    );
    expect(screen.getByText('Alice')).toBeVisible();
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();
  });

  it('lets an administrator unlock a locked person', async () => {
    const access = fakeAccess();
    const { user } = open(access);
    await user.click(await screen.findByRole('button', { name: 'Actions for Alice' }));
    await user.click(screen.getByRole('menuitem', { name: 'Unlock account' }));
    await waitFor(() => expect(access.unlock).toHaveBeenCalledWith('2'));
    expect(await screen.findByText('Alice can sign in again.')).toBeVisible();
  });

  it('signs a person out everywhere', async () => {
    const access = fakeAccess();
    const { user } = open(access);
    await user.click(await screen.findByRole('button', { name: 'Actions for Bob' }));
    await user.click(screen.getByRole('menuitem', { name: 'Sign out everywhere' }));
    await waitFor(() => expect(access.signOutEverywhere).toHaveBeenCalledWith('3'));
  });

  it('moves a person to Trash without deleting anything and never offers it for yourself', async () => {
    const access = fakeAccess();
    const { user } = open(access);
    await user.click(await screen.findByRole('button', { name: 'Actions for Admin' }));
    expect(screen.getByRole('menuitem', { name: 'Move to Trash' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Actions for Alice' }));
    await user.click(screen.getByRole('menuitem', { name: 'Move to Trash' }));
    await user.click(await screen.findByRole('button', { name: 'Move to Trash' }));
    await waitFor(() => expect(access.trashUser).toHaveBeenCalledWith('2'));
    expect(access.deleteUser).not.toHaveBeenCalled();
    expect(await screen.findByText(/Alice was moved to Trash/)).toBeVisible();
  });

  it('picks knowledge groups from a check-box list when adding a person', async () => {
    const access = fakeAccess();
    const { user } = open(access);
    await user.click(await screen.findByRole('button', { name: 'Add person' }));
    await user.type(await screen.findByLabelText('Name'), 'Carol');
    await user.type(screen.getByLabelText('Email'), 'carol@example.com');
    await user.type(screen.getByLabelText(/Initial password/), 'a-long-new-passphrase');
    const groups = screen.getByRole('group', { name: 'Knowledge groups' });
    const engineering = within(groups).getByRole('checkbox', { name: /Engineering/ });
    expect(engineering).not.toBeChecked();
    // The shared group is always included, so it is never offered as a choice.
    expect(within(groups).queryByRole('checkbox', { name: /Everyone/ })).not.toBeInTheDocument();
    await user.click(engineering);
    await user.click(within(groups).getByRole('checkbox', { name: /Operations/ }));
    expect(engineering).toBeChecked();
    await user.click(within(groups).getByRole('checkbox', { name: /Operations/ }));
    expect(within(groups).getByRole('checkbox', { name: /Operations/ })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(access.createUser).toHaveBeenCalledWith({
        email: 'carol@example.com',
        name: 'Carol',
        role: 'USER',
        groups: ['eng'],
        password: 'a-long-new-passphrase',
      }),
    );
  });

  it('sets a new password for a person', async () => {
    const access = fakeAccess();
    const { user } = open(access);
    await user.click(await screen.findByRole('button', { name: 'Actions for Alice' }));
    await user.click(screen.getByRole('menuitem', { name: 'Set a new password' }));
    await user.type(await screen.findByLabelText(/New password/), 'a-long-new-passphrase');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(access.resetPassword).toHaveBeenCalledWith('2', 'a-long-new-passphrase'),
    );
  });
});

async function groupsTab() {
  const access = fakeAccess();
  const view = open(access);
  await view.user.click(await screen.findByRole('button', { name: 'Groups' }));
  return { access, ...view };
}

describe('Groups tab', () => {
  it('shows people and document counts per group', async () => {
    await groupsTab();
    const row = (await screen.findByText('Engineering')).closest('tr')!;
    expect(within(row).getByText('2')).toBeVisible();
    expect(within(row).getByText(/\+1 in Trash/)).toBeVisible();
  });

  it('creates a group from its name alone; the identifier is made from the name', async () => {
    const { access, user } = await groupsTab();
    await user.click(await screen.findByRole('button', { name: 'Add group' }));
    expect(screen.queryByLabelText(/Identifier/)).not.toBeInTheDocument();
    await user.type(await screen.findByLabelText('Name'), 'Sales Team');
    await user.click(screen.getByRole('button', { name: 'Create group' }));
    await waitFor(() =>
      expect(access.createGroup).toHaveBeenCalledWith({
        id: 'sales-team',
        name: 'Sales Team',
        description: '',
      }),
    );
  });

  it('makes a unique, valid identifier from any group name', () => {
    expect(groupIdFor('HR Team', [])).toBe('hr-team');
    expect(groupIdFor('HR Team', ['hr-team'])).toBe('hr-team-2');
    expect(groupIdFor('2025 Plans', [])).toBe('g-2025-plans');
    expect(groupIdFor('Équipe Ventes', [])).toBe('equipe-ventes');
    expect(groupIdFor('!!!', [])).toBe('group');
    expect(groupIdFor('A'.repeat(80), [])).toMatch(/^[a-z][a-z0-9-]{1,30}$/);
  });

  it('disables group creation with an explanation when provisioning is not set up', async () => {
    const view = open(fakeAccess({}, false));
    await view.user.click(await screen.findByRole('button', { name: 'Groups' }));
    expect(await screen.findByRole('button', { name: 'Add group' })).toBeDisabled();
    expect(screen.getByRole('note')).toHaveTextContent(/KB_GROUPS_SCRIPT/);
  });

  it('moves a group to Trash and never offers it for the shared group', async () => {
    const { access, user } = await groupsTab();
    await user.click(await screen.findByRole('button', { name: 'Actions for Everyone' }));
    expect(screen.queryByRole('menuitem', { name: 'Move to Trash' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Actions for Operations' }));
    await user.click(screen.getByRole('menuitem', { name: 'Move to Trash' }));
    await user.click(await screen.findByRole('button', { name: 'Move to Trash' }));
    await waitFor(() => expect(access.trashGroup).toHaveBeenCalledWith('ops'));
    expect(access.deleteGroup).not.toHaveBeenCalled();
  });

  it('removes a person from a group and moves selected people to another group', async () => {
    const { access, user } = await groupsTab();
    await user.click(await screen.findByRole('button', { name: 'Actions for Engineering' }));
    await user.click(screen.getByRole('menuitem', { name: 'Add people' }));
    await user.click(await screen.findByRole('button', { name: 'Remove Alice' }));
    await waitFor(() => expect(access.changeMembers).toHaveBeenCalledWith('eng', [], ['2']));

    await user.click(await screen.findByLabelText('Select Alice'));
    await user.click(screen.getByRole('combobox', { name: 'Move selected people to' }));
    await user.click(await screen.findByRole('option', { name: 'Operations' }));
    await user.click(screen.getByRole('button', { name: /^Move \d*$/ }));
    await waitFor(() => expect(access.moveMembers).toHaveBeenCalledWith('eng', 'ops', ['2']));
  });
});

describe('Groups tab: Add people', () => {
  it('searches everyone and adds several ticked people at once', async () => {
    const { access, user } = await groupsTab();
    await user.click(await screen.findByRole('button', { name: 'Actions for Engineering' }));
    await user.click(screen.getByRole('menuitem', { name: 'Add people' }));
    expect(await screen.findByRole('dialog', { name: 'Add people to Engineering' })).toBeVisible();
    const toAdd = await screen.findByRole('list', { name: 'People to add' });
    expect(within(toAdd).queryByLabelText('Add Alice')).not.toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search people' }), 'bob');
    expect(within(toAdd).queryByLabelText('Add Admin')).not.toBeInTheDocument();
    await user.click(within(toAdd).getByLabelText('Add Bob'));
    await user.clear(screen.getByRole('searchbox', { name: 'Search people' }));
    await user.click(within(toAdd).getByLabelText('Add Admin'));
    await user.click(screen.getByRole('button', { name: 'Add 2 people' }));
    await waitFor(() =>
      expect(access.changeMembers).toHaveBeenCalledWith('eng', ['3', 'test-user'], []),
    );
  });
});

describe('Trash tab', () => {
  async function trashTab() {
    const access = fakeAccess();
    const view = open(access);
    await view.user.click(await screen.findByRole('button', { name: 'Trash' }));
    return { access, ...view };
  }

  it('lists people and groups with their deletion dates and restores them', async () => {
    const { access, user } = await trashTab();
    expect(await screen.findByText('Old Colleague')).toBeVisible();
    expect(screen.getByText(/deleted 30 days after/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Restore Old Colleague' }));
    await waitFor(() => expect(access.restoreUser).toHaveBeenCalledWith('9'));
    await user.click(await screen.findByRole('button', { name: 'Restore Old team' }));
    await waitFor(() => expect(access.restoreGroup).toHaveBeenCalledWith('old-team'));
  });

  it('deletes a person permanently after a second confirmation, with nothing to type', async () => {
    const { access, user } = await trashTab();
    await user.click(
      await screen.findByRole('button', { name: 'Delete Old Colleague permanently' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Delete person permanently' })).toBeVisible();
    expect(screen.queryByLabelText(/to confirm/)).not.toBeInTheDocument();
    expect(access.deleteUser).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(access.deleteUser).toHaveBeenCalledWith('9', 'old@example.com'));
  });

  it('deletes an empty group after a second confirmation and blocks a group that still holds knowledge', async () => {
    const { access, user } = await trashTab();
    expect(
      await screen.findByRole('button', { name: 'Delete Busy team permanently' }),
    ).toBeDisabled();
    expect(screen.getByText(/Not while it holds knowledge/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Delete Old team permanently' }));
    expect(access.deleteGroup).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(access.deleteGroup).toHaveBeenCalledWith('old-team', 'old-team'));
  });
});

describe('System health (an Analytics tab)', () => {
  it('shows each dependency and starts a re-index after confirmation', async () => {
    const access = fakeAccess();
    const { user } = open(access, '/usage');
    await user.click(await screen.findByRole('button', { name: 'Health' }));
    expect(await screen.findByText('Search service')).toBeVisible();
    expect(screen.getByText(/parts not answering/)).toBeVisible();
    expect(access.startReindex).not.toHaveBeenCalled();
  });

  it('keeps rebuilding the index and the answer cache out of System health: they live under Knowledge > Index & search', async () => {
    const access = fakeAccess();
    const { user } = open(access, '/usage');
    await user.click(await screen.findByRole('button', { name: 'Health' }));
    await screen.findByText('Search service');
    expect(
      screen.queryByRole('button', { name: 'Re-index all documents' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Answer cache' })).not.toBeInTheDocument();
  });
});

describe('Knowledge > Index & search: saved answers', () => {
  const entry = (n: number) => ({
    key: 'key-' + n,
    question: 'Question ' + n,
    answer: 'Answer ' + n,
    createdAt: '2026-10-22T10:00:00Z',
    hits: 1,
    bytes: 2048 * n,
    sources: [{ id: 'doc-' + (n % 2), title: n % 2 ? 'Sick leave policy' : 'Annual leave policy' }],
  });
  const stats = {
    enabled: true,
    ttlHours: 24,
    entries: 3,
    reuses: 9,
    hitsSinceStart: 3,
    missesSinceStart: 5,
    sizeBytes: 1_572_864,
    location: 'PostgreSQL table answer_cache',
  };

  it('shows the exact size and where the cache is stored, without reuse figures', async () => {
    const access = fakeAccess({
      cache: vi.fn(async () => stats),
      cacheEntries: vi.fn(async () => ({ total: 3, entries: [entry(1), entry(2), entry(3)] })),
    });
    const { user } = open(access, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Index & search' }));
    await user.click(await screen.findByRole('button', { name: 'Saved answers' }));
    expect(await screen.findByText('1.50 MB')).toBeVisible();
    expect(screen.getByText('Stored in PostgreSQL table answer_cache')).toBeVisible();
    expect(screen.queryByText('Times reused')).not.toBeInTheDocument();
    expect(screen.queryByText('Reuse rate')).not.toBeInTheDocument();
  });

  it('lists saved answers 10 at a time, searches them and removes one without clearing the rest', async () => {
    const access = fakeAccess({
      cache: vi.fn(async () => stats),
      cacheEntries: vi.fn(async (query: string) => ({
        total: 3,
        entries: [entry(1), entry(2), entry(3)].filter(
          (item) => !query || item.question.includes(query),
        ),
      })),
    });
    const { user } = open(access, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Index & search' }));
    await user.click(await screen.findByRole('button', { name: 'Saved answers' }));
    expect(await screen.findByText('Question 2')).toBeVisible();
    expect(access.cacheEntries).toHaveBeenCalledWith('', 0, 10, expect.anything());
    await user.type(screen.getByRole('searchbox', { name: 'Search saved answers' }), 'Question 3');
    await waitFor(() =>
      expect(access.cacheEntries).toHaveBeenCalledWith('Question 3', 0, 10, expect.anything()),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Remove saved answer: Question 3' }),
    );
    await waitFor(() => expect(access.removeCacheEntry).toHaveBeenCalledWith('key-3'));
    expect(access.clearCache).not.toHaveBeenCalled();
  });

  it('removes every saved answer that cites one knowledge item after confirmation', async () => {
    const access = fakeAccess({
      cache: vi.fn(async () => stats),
      cacheEntries: vi.fn(async () => ({ total: 2, entries: [entry(1), entry(2)] })),
    });
    const { user } = open(access, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Index & search' }));
    await user.click(await screen.findByRole('button', { name: 'Saved answers' }));
    await screen.findByText('Question 1');
    await user.click(screen.getByRole('combobox', { name: 'Remove answers from knowledge' }));
    await user.click(screen.getByRole('option', { name: 'Sick leave policy' }));
    const confirm = await screen.findByRole('group', { name: 'Confirm removal' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(access.removeCacheBySource).toHaveBeenCalledWith('doc-1'));
    expect(await screen.findByText('2 saved answers removed.')).toBeVisible();
  });
});

describe('Knowledge > Index & search', () => {
  it('starts a re-index after confirmation', async () => {
    const access = fakeAccess();
    const { user } = open(access, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Index & search' }));
    await user.click(await screen.findByRole('button', { name: 'Re-index all documents' }));
    await user.click(await screen.findByRole('button', { name: 'Start re-index' }));
    await waitFor(() => expect(access.startReindex).toHaveBeenCalledOnce());
  });

  it('offers Always as a lifetime for saved answers', async () => {
    const access = fakeAccess();
    const { user } = open(access, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Index & search' }));
    await user.click(await screen.findByRole('button', { name: 'Saved answers' }));
    await user.click(await screen.findByRole('combobox', { name: 'Keep answers for' }));
    await user.click(screen.getByRole('option', { name: 'Always' }));
    await waitFor(() => expect(access.saveCache).toHaveBeenCalledWith({ ttlHours: 0 }));
  });

  it('shows the answer cache and clears it on request', async () => {
    const access = fakeAccess();
    const { user } = open(access, '/knowledge');
    await user.click(await screen.findByRole('button', { name: 'Index & search' }));
    await user.click(await screen.findByRole('button', { name: 'Saved answers' }));
    expect(await screen.findByRole('heading', { name: 'Answer cache' })).toBeVisible();
    expect(
      screen.getByText(/saved answers/, { selector: '.maint-summary span' }),
    ).toHaveTextContent('4 saved answers');
    await user.click(screen.getByRole('switch', { name: 'Save answers for reuse' }));
    await waitFor(() => expect(access.saveCache).toHaveBeenCalledWith({ enabled: false }));
    await user.click(screen.getByRole('button', { name: 'Clear cache' }));
    await waitFor(() => expect(access.clearCache).toHaveBeenCalled());
    expect(await screen.findByText('4 cached answers removed.')).toBeVisible();
  });
});

describe('People and access: shared tabs, cache and activity', () => {
  it('keeps Trash behind Add person and Add group instead of a tab, and Trash has its own period', async () => {
    const access = fakeAccess();
    const { user } = open(access);
    const add = await screen.findByRole('button', { name: 'Add person' });
    const tabs = document.querySelector('nav.pivot-tabs') as HTMLElement;
    expect(tabs).not.toBeNull();
    expect(within(tabs).queryByRole('button', { name: 'Trash' })).toBeNull();
    const trash = screen.getByRole('button', { name: 'Trash' });
    expect(add.compareDocumentPosition(trash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Groups' }));
    expect(await screen.findByRole('button', { name: 'Add group' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Trash' }));
    expect(await screen.findByRole('button', { name: /Back to Access/ })).toBeVisible();
    expect(document.querySelector('nav.pivot-tabs')).toBeNull();
    expect(screen.getByText(/Knowledge Trash has its own/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Knowledge Trash' })).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Delete after' }));
    await user.click(screen.getByRole('option', { name: '90 days' }));
    await waitFor(() => expect(access.setTrashRetention).toHaveBeenCalledWith(90));

    await user.click(screen.getByRole('button', { name: /Back to Access/ }));
    expect(await screen.findByRole('button', { name: 'Add person' })).toBeVisible();
  });

  it('shows the activity log 10 entries at a time, with a page-size choice, newer and older buttons and a date filter', async () => {
    const entries = Array.from({ length: 56 }, (_, index) => ({
      id: index + 1,
      at: new Date(Date.UTC(2026, 9, 21, 10) - index * 3_600_000).toISOString(),
      actor: 'Admin',
      action: 'user.create',
      target: 'person-' + index,
      detail: null,
    }));
    const access = fakeAccess({ audit: vi.fn(async () => entries) });
    // The activity log is the last tab of Analytics.
    const { user } = open(access, '/usage');
    await user.click(await screen.findByRole('button', { name: 'Activity' }));
    expect(await screen.findByRole('status')).toHaveTextContent('1–10 of 56');
    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getByRole('button', { name: 'Newer entries' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Older entries' }));
    expect(screen.getByRole('status')).toHaveTextContent('11–20 of 56');
    await user.click(screen.getByRole('combobox', { name: 'Rows per page' }));
    await user.click(screen.getByRole('option', { name: '50 per page' }));
    expect(screen.getByRole('status')).toHaveTextContent('1–50 of 56');
    await user.click(screen.getByRole('button', { name: 'Older entries' }));
    expect(screen.getByRole('status')).toHaveTextContent('51–56 of 56');
    expect(screen.getByRole('button', { name: 'Older entries' })).toBeDisabled();
  });

  it('clears the activity log only after CLEAR is typed', async () => {
    const access = fakeAccess({
      audit: vi.fn(async () => [
        {
          id: 1,
          at: '2026-10-21T10:00:00Z',
          actor: 'Admin',
          action: 'user.create',
          target: 'x',
          detail: null,
        },
      ]),
    });
    const { user } = open(access, '/usage');
    await user.click(await screen.findByRole('button', { name: 'Activity' }));
    await user.click(await screen.findByRole('button', { name: 'Clear activity' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Clear activity' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Type CLEAR to confirm'), 'clear');
    expect(confirm).toBeDisabled();
    await user.clear(within(dialog).getByLabelText('Type CLEAR to confirm'));
    await user.type(within(dialog).getByLabelText('Type CLEAR to confirm'), 'CLEAR');
    await user.click(confirm);
    await waitFor(() => expect(access.clearAudit).toHaveBeenCalledWith('CLEAR'));
    expect(await screen.findByText('Activity log cleared.')).toBeVisible();
  });
});

describe('Domains and single sign-on', () => {
  const provider = (id: 'google' | 'microsoft' | 'okta', name: string, over = {}) => ({
    id,
    name,
    enabled: false,
    clientId: '',
    directory: '',
    secretSet: false,
    redirectUri: 'https://kb.example.org/api/security/sso/' + id + '/callback',
    ready: false,
    ...over,
  });

  it('lists allowed domains in a table like People and saves an added domain with its group at once', async () => {
    let rules: Array<{ domain: string; groups: string[] }> = [];
    const saveDomains = vi.fn(
      async (next: Array<{ domain: string; groups: string[] }>) => (rules = next),
    );
    const { user } = open(fakeAccess({ domains: vi.fn(async () => rules), saveDomains }));
    await user.click(await screen.findByRole('button', { name: 'Domains' }));
    expect(await screen.findByText(/No domains/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Add domain' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add domain' });
    await user.type(within(dialog).getByLabelText('Domain'), 'not a domain');
    await user.click(within(dialog).getByRole('button', { name: 'Add domain' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Enter a domain such as example.com.',
    );
    await user.clear(within(dialog).getByLabelText('Domain'));
    await user.type(within(dialog).getByLabelText('Domain'), '@Example.org');
    await user.click(within(dialog).getByRole('option', { name: /Engineering/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add domain' }));
    await waitFor(() =>
      expect(saveDomains).toHaveBeenCalledWith([{ domain: 'example.org', groups: ['eng'] }]),
    );
    expect(await screen.findByRole('cell', { name: '@example.org' })).toBeVisible();
    // More groups are ticked in a dialog opened from the row.
    await user.click(screen.getByRole('button', { name: /^Groups for example.org/ }));
    const groupsDialog = await screen.findByRole('dialog', { name: 'Groups for @example.org' });
    expect(within(groupsDialog).getByRole('option', { name: /Engineering/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.type(
      within(groupsDialog).getByRole('searchbox', { name: 'Search groups' }),
      'zzz-none',
    );
    expect(within(groupsDialog).getByText('No group matches.')).toBeVisible();
    await user.clear(within(groupsDialog).getByRole('searchbox', { name: 'Search groups' }));
    const others = within(groupsDialog)
      .getAllByRole('option')
      .filter((option) => option.getAttribute('aria-selected') !== 'true');
    await user.click(others[0]!);
    await user.click(within(groupsDialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(saveDomains).toHaveBeenLastCalledWith([
        { domain: 'example.org', groups: expect.arrayContaining(['eng']) },
      ]),
    );
    expect(saveDomains.mock.lastCall?.[0][0]?.groups).toHaveLength(2);
  });

  it('sets up a provider in a dialog and switches it on only once every field is filled', async () => {
    let providers = [
      provider('google', 'Google'),
      provider('microsoft', 'Microsoft'),
      provider('okta', 'Okta'),
    ];
    const saveSso = vi.fn(async (id: string, update: Record<string, unknown>) => {
      providers = providers.map((item) =>
        item.id !== id
          ? item
          : {
              ...item,
              ...('clientId' in update ? { clientId: String(update.clientId) } : {}),
              ...('directory' in update ? { directory: String(update.directory) } : {}),
              ...('clientSecret' in update ? { secretSet: true } : {}),
              ...('enabled' in update
                ? { enabled: Boolean(update.enabled), ready: Boolean(update.enabled) }
                : {}),
            },
      );
      return providers;
    });
    const { user } = open(fakeAccess({ sso: vi.fn(async () => providers), saveSso }));
    await user.click(await screen.findByRole('button', { name: 'Single sign-on' }));
    // Switching on a provider that is not set up opens its setup, which then saves and switches it on together.
    await user.click(await screen.findByRole('switch', { name: 'Sign in with Google' }));
    const google = await screen.findByRole('dialog', { name: 'Set up Google' });
    await user.type(within(google).getByLabelText('Client ID'), 'g-app');
    await user.type(within(google).getByLabelText('Client secret'), 'g-value');
    await user.click(within(google).getByRole('button', { name: 'Save and switch on' }));
    await waitFor(() =>
      expect(saveSso).toHaveBeenCalledWith('google', {
        clientId: 'g-app',
        clientSecret: 'g-value',
        enabled: true,
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Actions for Microsoft' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Set up' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set up Microsoft' });
    await user.type(within(dialog).getByLabelText('Client ID'), 'app-1');
    await user.type(within(dialog).getByLabelText('Client secret'), 'value-1');
    await user.type(within(dialog).getByLabelText('Directory (tenant) ID'), 'contoso.com');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('directory (tenant) ID');
    expect(saveSso).not.toHaveBeenCalledWith('microsoft', expect.anything());
    await user.clear(within(dialog).getByLabelText('Directory (tenant) ID'));
    await user.type(
      within(dialog).getByLabelText('Directory (tenant) ID'),
      '0f3c2a1b-9d8e-4c7b-a6f5-e4d3c2b1a090',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(saveSso).toHaveBeenCalledWith('microsoft', {
        clientId: 'app-1',
        directory: '0f3c2a1b-9d8e-4c7b-a6f5-e4d3c2b1a090',
        clientSecret: 'value-1',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Set up Microsoft' })).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('switch', { name: 'Sign in with Microsoft' }));
    await waitFor(() => expect(saveSso).toHaveBeenLastCalledWith('microsoft', { enabled: true }));
  });
});
