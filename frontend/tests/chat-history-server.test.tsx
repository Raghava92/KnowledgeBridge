import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { QueryHistoryProvider, useQueryHistory } from '../src/features/ask/QueryHistory';
import type { Conversation } from '../src/features/ask/QueryHistory';
import { PersonalizationProvider } from '../src/app/PersonalizationProvider';
import { ServicesProvider } from '../src/services/ServicesProvider';
import type { AppServices } from '../src/services/ServicesProvider';
import { createUiServices } from './workspace-fixtures';
import { answerFixture } from './workspace-fixtures';

function savedChat(title: string, updatedAt: number): Conversation {
  return {
    id: crypto.randomUUID(),
    title,
    createdAt: updatedAt,
    updatedAt,
    demo: false,
    submitted: null,
    historyId: null,
    draft: { question: '', mode: 'synthesis', tone: 'balanced', entitySearch: true },
    turns: [
      {
        id: crypto.randomUUID(),
        input: { question: title + '?', mode: 'synthesis', tone: 'balanced', entitySearch: true },
        response: answerFixture,
      },
    ],
  } as unknown as Conversation;
}

function setup(serverChats: Conversation[]) {
  const chats = {
    list: vi.fn(async () => serverChats),
    save: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
  };
  const services = { ...createUiServices('USER'), chats } as unknown as AppServices;
  const client = new QueryClient();
  const userId = 'chat-sync-' + crypto.randomUUID();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <PersonalizationProvider userId={userId}>
          <QueryHistoryProvider userId={userId}>{children}</QueryHistoryProvider>
        </PersonalizationProvider>
      </ServicesProvider>
    </QueryClientProvider>
  );
  return { chats, hook: renderHook(useQueryHistory, { wrapper }) };
}

describe('Chat history on the server', () => {
  it('brings back the chats saved on the server after the app was closed', async () => {
    const kept = savedChat('Leave policy', 1_700_000_000_000);
    const { hook } = setup([kept]);
    await waitFor(() =>
      expect(hook.result.current.entries.map((entry) => entry.title)).toEqual(['Leave policy']),
    );
  });

  it('saves a renamed chat and deletes removed and cleared chats there too', async () => {
    const first = savedChat('First', 1_700_000_000_000);
    const second = savedChat('Second', 1_700_000_100_000);
    const { chats, hook } = setup([second, first]);
    await waitFor(() => expect(hook.result.current.entries).toHaveLength(2));
    act(() => hook.result.current.rename(first.id, 'First, renamed'));
    await waitFor(
      () =>
        expect(chats.save).toHaveBeenCalledWith(
          first.id,
          expect.objectContaining({ title: 'First, renamed' }),
        ),
      { timeout: 3000 },
    );
    expect(chats.save).not.toHaveBeenCalledWith(second.id, expect.anything());
    act(() => hook.result.current.remove(second.id));
    await waitFor(() => expect(chats.remove).toHaveBeenCalledWith(second.id), { timeout: 3000 });
    act(() => hook.result.current.clear());
    await waitFor(() => expect(chats.clear).toHaveBeenCalled(), { timeout: 3000 });
  });
});
