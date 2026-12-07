import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/app/App';
import type { AppServices } from '../src/services/ServicesProvider';
import type { KnowledgeItem, QueryResult, Source } from '../src/domain/knowledge';
import type { SessionUser } from '../src/domain/session';
import { ServiceError } from '../src/services/errors';

export async function chooseQueryMode(
  user: ReturnType<typeof userEvent.setup>,
  label: 'AI' | 'Search',
) {
  await openQuerySettings(user);
  const mode = screen.getByRole('combobox', { name: 'Query mode' });
  if (!mode.textContent?.includes(label)) {
    await user.click(mode);
    await user.click(screen.getByRole('option', { name: label }));
  }
  await user.click(
    within(screen.getByRole('dialog', { name: 'Query settings' })).getByRole('button', {
      name: 'Close dialog',
    }),
  );
  await waitFor(() => {
    if (screen.queryByRole('dialog', { name: 'Query settings' }))
      throw new Error('Query settings is closing');
  });
}

export async function openQuerySettings(user: ReturnType<typeof userEvent.setup>) {
  const trigger = screen.getByRole('button', { name: 'Query settings' });
  if (trigger.getAttribute('aria-expanded') === 'true') return;
  await user.click(trigger);
}

export async function chooseQueryModel(
  user: ReturnType<typeof userEvent.setup>,
  name: string | RegExp,
) {
  await openQuerySettings(user);

  await user.click(await screen.findByRole('menuitemradio', { name }));
}

export const documentFixture: KnowledgeItem = {
  id: 'test-source',
  title: 'Migration decision',
  content: 'Avery Chen approved PostgreSQL.',
  type: 'note',
  owner: 'Avery Chen',
  createdAt: '2026-03-14T09:00:00.000Z',
  status: 'completed',
  hidden: false,
};
export const sourceFixture: Source = {
  id: documentFixture.id,
  title: documentFixture.title,
  type: 'note',
  owner: 'Avery Chen',
  createdAt: documentFixture.createdAt,
  rank: 1,
  snippet: documentFixture.content,
};
export const answerFixture: QueryResult = {
  kind: 'answer',
  answer: 'PostgreSQL was approved.',
  sources: [sourceFixture],
  citations: [{ sourceId: sourceFixture.id, snippet: sourceFixture.snippet }],
};

export function createUiServices(role: SessionUser['role'] | null = 'USER'): AppServices {
  const identity: SessionUser = { id: 'test-user', name: 'Test account', role: role ?? 'USER' };
  return {
    mode: 'demo',
    session: {
      getSession: async () => (role ? identity : null),
      signIn: async () => identity,
      signOut: async () => {},
    },
    knowledge: {
      query: async () => ({ kind: 'search', sources: [sourceFixture] }),
      list: async () => [documentFixture],
      get: async (id) => {
        if (id !== documentFixture.id) throw new ServiceError('not-found');
        return documentFixture;
      },
      create: async (input) => ({ ...documentFixture, ...input, status: 'pending' }),
      upload: async () => ({ ...documentFixture, status: 'pending' }),
      update: async (_id, input) => ({ ...documentFixture, ...input, status: 'pending' }),
      retryIngestion: async () => ({ ...documentFixture, status: 'pending' }),
      softDelete: async () => {},
      restore: async () => {},
      delete: async () => {},
    },
    files: {
      saveWorkspace: async (input) => ({
        ...documentFixture,
        ...input.metadata,
        id: input.workspaceId ?? documentFixture.id,
        workspaceNotes: input.notes,
        content: input.notes,
        status: 'pending',
        attachments: input.files.map((file, index) => ({
          id: 'file-' + index,
          name: file.name,
          size: file.size,
          mime: file.type,
          status: 'ready' as const,
        })),
      }),
      uploadMany: async (files, _requestId, metadata, workspaceId) => ({
        ...documentFixture,
        ...metadata,
        id: workspaceId ?? documentFixture.id,
        status: 'pending',
        attachments: files.map((file, index) => ({
          id: 'file-' + index,
          name: file.name,
          size: file.size,
          mime: file.type,
          status: 'ready' as const,
        })),
      }),
      updateMetadata: async (_id, metadata) => ({ ...documentFixture, ...metadata }),
      read: async () => {
        throw new ServiceError('not-found');
      },
      replace: async (_id, _file, _requestId, metadata) => ({
        ...documentFixture,
        ...metadata,
        status: 'pending',
      }),
    },
    trash: {
      list: async () => ({ retentionDays: 30, entries: [], folders: [] }),
      move: async () => {},
      restore: async () => {},
      delete: async () => {},
      deleteFile: async () => {},
      empty: async () => {},
      setRetention: async (retentionDays) => ({ retentionDays, entries: [], folders: [] }),
    },
    entities: {
      forSource: async () => [{ id: 'incomplete', name: null, kind: 'unknown' }],
      choices: async () => [],
    },
    usage: {
      get: async () => ({
        description: 'Test service values',
        rows: [
          { operation: 'Search', count: 2, estimatedTokens: null, estimatedCost: null },
          {
            operation: 'Synthesis',
            count: 1,
            estimatedTokens: 500,
            estimatedCost: { amount: 0.01, currency: 'USD' },
          },
        ],
      }),
    },
  };
}

export function prepareWorkspace() {
  for (const key of Object.keys(localStorage))
    if (
      key.startsWith('knowledgebridge.appearance.v1.') ||
      key === 'knowledgebridge.demo.models.v1'
    )
      localStorage.removeItem(key);
  localStorage.removeItem('kb.theme');
  localStorage.removeItem('kb.blur');
  localStorage.removeItem('knowledgebridge.entity-search');
  localStorage.removeItem('knowledgebridge.personalization.v1.test-user');
  window.sessionStorage.clear(); // a question left half-typed by one test must not appear in the next
  window.history.replaceState(null, '', '/');
  // jsdom has no system appearance API. Production uses the real browser API.
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (media: string) =>
      Object.assign(new EventTarget(), {
        media,
        matches: false,
        onchange: null,
        addListener() {},
        removeListener() {},
      }),
  });
}

export function renderWorkspace(services: AppServices, path = '/') {
  window.history.replaceState(null, '', path);
  return { user: userEvent.setup(), ...render(<App services={services} />) };
}
