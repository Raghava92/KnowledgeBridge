// Isolated browser fixture, excluded from the normal application build. All mutations affect these in-memory records.
import { createRoot } from 'react-dom/client';
import { App } from '../../src/app/App';
import { createDemoServices } from '../../src/mocks/services';
import { demoAccounts, demoPassword } from '../../src/mocks/session';
import { createSpringServices } from '../../src/services/springTransports';
import { ServiceError } from '../../src/services/errors';
import type { Folder, FolderInput } from '../../src/services/folderService';
import type { AccessUser, AccessGroup } from '../../src/services/accessService';
import type { PluginProfile, TrashedPlugin } from '../../src/services/pluginService';
import '../../src/styles/global.css';
import '../../src/styles/keyframes.css';
import '../../src/styles/folders.css';
import '../../src/styles/plugins.css';
import '../../src/styles/fluid.css';
import '../../src/styles/compact.css';
import '../../src/styles/menus.css';
import '../../src/styles/cards.css';
import '../../src/styles/themes.css';
import '../../src/styles/blur-themes.css';
import '../../src/styles/motion-overlays.css';

declare global {
  interface Window {
    __round2Events: {
      folderCreates: FolderInput[];
      folderMoves: Array<{ ids: string[]; folderId: string | null }>;
      restoredPlugins: string[];
      removedPlugins: string[];
      folderUpdates: Array<{ id: string; input: FolderInput }>;
      folderMerges: Array<{ from: string; to: string }>;
      createdGroups: string[];
    };
  }
}
async function mount() {
  const services = createDemoServices();
  const params = new URLSearchParams(location.search);
  const role = params.get('role') === 'user' ? 0 : 1;
  await services.session.signIn({ email: demoAccounts[role].email, password: demoPassword });
  const backend = createSpringServices();
  if (!backend.access || !backend.plugins)
    throw new Error('The existing service adapters are required by the fixture.');
  const events = {
    folderCreates: [] as FolderInput[],
    folderMoves: [] as Array<{ ids: string[]; folderId: string | null }>,
    restoredPlugins: [] as string[],
    removedPlugins: [] as string[],
    folderUpdates: [] as Array<{ id: string; input: FolderInput }>,
    folderMerges: [] as Array<{ from: string; to: string }>,
    createdGroups: [] as string[],
  };
  window.__round2Events = events;
  const folders: Folder[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Engineering',
      path: 'Engineering',
      parentId: null,
      items: 4,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Policies',
      path: 'Engineering/Policies',
      parentId: '11111111-1111-4111-8111-111111111111',
      items: 0,
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Operations',
      path: 'Operations',
      parentId: null,
      items: 0,
    },
  ];
  function createFolder(input: FolderInput) {
    const parent = folders.find((folder) => folder.id === input.parentId);
    const folder: Folder = {
      id: crypto.randomUUID(),
      name: input.name,
      path: parent ? parent.path + '/' + input.name : input.name,
      parentId: input.parentId ?? null,
      items: 0,
    };
    folders.push(folder);
    events.folderCreates.push(input);
    return folder;
  }
  services.folders = {
    list: async () => [...folders],
    create: async (input) => createFolder(input),
    update: async (id, input) => {
      const at = folders.findIndex((folder) => folder.id === id);
      if (at < 0) throw new ServiceError('not-found');
      events.folderUpdates.push({ id, input });
      const parent = folders.find((folder) => folder.id === input.parentId);
      folders[at] = {
        ...folders[at]!,
        ...input,
        path: parent ? parent.path + '/' + input.name : input.name,
      };
      return folders[at]!;
    },
    merge: async (from, to) => {
      events.folderMerges.push({ from, to });
      const target = folders.find((folder) => folder.id === to);
      if (!target) throw new ServiceError('not-found');
      return target;
    },
    remove: async () => {
      throw new ServiceError('unavailable', 'Folder deletion is outside this fixture.');
    },
    ensurePath: async () => {
      throw new ServiceError('unavailable', 'Folder upload is outside this fixture.');
    },
    move: async (ids, folderId) => {
      events.folderMoves.push({ ids, folderId });
      return ids.length;
    },
  };
  const people: AccessUser[] = [
    {
      id: 'demo-admin',
      name: 'Example admin',
      email: 'admin@example.invalid',
      role: 'ADMIN',
      groups: [],
      enabled: true,
      locked: false,
      createdAt: '2026-01-01T10:00:00Z',
      lastLoginAt: null,
    },
    {
      id: 'example-member',
      name: 'Example member',
      email: 'member@example.invalid',
      role: 'USER',
      groups: [],
      enabled: true,
      locked: false,
      createdAt: '2026-01-01T10:00:00Z',
      lastLoginAt: null,
    },
  ];
  const groups: AccessGroup[] = [
    {
      id: 'kb-all',
      name: 'Everyone',
      description: '',
      system: true,
      members: 2,
      documents: 4,
      trashed: 0,
      ready: true,
    },
    {
      id: 'kb-eng',
      name: 'Engineering',
      description: 'Product and platform knowledge',
      system: false,
      members: 1,
      documents: 2,
      trashed: 0,
      ready: true,
    },
  ];
  services.access = {
    ...backend.access,
    users: async () => people,
    groups: async () => [...groups],
    createGroup: async (input) => {
      const group = {
        ...input,
        description: input.description ?? '',
        system: false,
        members: 0,
        documents: 0,
        trashed: 0,
        ready: true,
      };
      groups.push(group);
      events.createdGroups.push(input.name);
      return group;
    },
    audit: async () =>
      Array.from({ length: 22 }, (_, index) => ({
        id: index + 1,
        at: '2026-11-25T10:00:00Z',
        action: 'user.update',
        actor: 'Example admin',
        target: 'Example member',
        detail: '',
      })),
    capabilities: async () => ({ groupProvisioning: true }),
    trash: async () => ({ people: [], groups: [], retentionDays: 30 }),
  };
  let trashed: TrashedPlugin[] = ['Alpha', 'Beta', 'Gamma'].map((name, index) => ({
    key: 'fixture-' + index,
    custom: true,
    name: 'Example ' + name,
    trashedAt: '2026-11-25T10:00:00Z',
  }));
  const profile = (key: string): PluginProfile => ({
    key,
    custom: true,
    name: 'Example plugin',
    enabled: false,
    active: 'api',
  });
  services.plugins = {
    ...backend.plugins,
    custom: async () => [],
    removed: async () => [],
    trashed: async () => [...trashed],
    restore: async (key) => {
      events.restoredPlugins.push(key);
      trashed = trashed.filter((plugin) => plugin.key !== key);
      return profile(key);
    },
    remove: async (key) => {
      if (params.get('failDelete') === key)
        throw new ServiceError('server', 'Fixture deletion refused.');
      events.removedPlugins.push(key);
      trashed = trashed.filter((plugin) => plugin.key !== key);
    },
  };
  services.mode = 'backend';
  createRoot(document.getElementById('root')!).render(<App services={services} />);
}
void mount().catch((error) => {
  document.getElementById('root')!.textContent = String(error);
});
