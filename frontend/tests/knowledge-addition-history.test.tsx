import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { PersonalizationProvider } from '../src/app/PersonalizationProvider';
import {
  emptyConversation,
  QueryHistoryProvider,
  useQueryHistory,
} from '../src/features/ask/QueryHistory';
import { refreshKnowledge } from '../src/features/knowledge/queries';
import { answerFixture } from './workspace-fixtures';

it('keeps current, saved and undo responses when an unrelated source is added, but clears them on an edit/access change', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <PersonalizationProvider userId="addition-test">
        <QueryHistoryProvider>{children}</QueryHistoryProvider>
      </PersonalizationProvider>
    </QueryClientProvider>
  );
  const { result, unmount } = renderHook(useQueryHistory, { wrapper });
  act(() =>
    result.current.setConversation({
      ...emptyConversation(),
      turns: [
        {
          id: 'turn',
          input: { question: 'Original question', mode: 'search' },
          response: answerFixture,
        },
      ],
    }),
  );
  act(() => result.current.editQuestion('turn', 'Edited question'));
  const id = result.current.conversation.historyId ?? '';
  act(() => result.current.complete(id, answerFixture));
  client.setQueryData(['ask', 'addition-test', 'previous-request'], answerFixture);
  const list = new QueryObserver(client, {
    queryKey: ['knowledge', 'addition-test', 'list'],
    initialData: ['original'],
    staleTime: Infinity,
    queryFn: async () => ['original', 'new-source'],
  });
  const unsubscribe = list.subscribe(() => {});
  await act(async () => {
    await refreshKnowledge(client, result.current.invalidateEvidence, 'addition');
  });
  expect(client.getQueryData(['knowledge', 'addition-test', 'list'])).toEqual([
    'original',
    'new-source',
  ]);
  expect(result.current.conversation.turns[0]?.response).toEqual(answerFixture);
  expect(result.current.entries[0]?.turns[0]?.response).toEqual(answerFixture);
  expect(result.current.conversation.turns[0]?.revisions?.[0]?.response).toEqual(answerFixture);
  act(() => result.current.undoEdit(id));
  expect(result.current.conversation.turns[0]?.response).toEqual(answerFixture);
  await act(async () => {
    await refreshKnowledge(client, result.current.invalidateEvidence);
  });
  expect(result.current.conversation.turns[0]?.response).toBeUndefined();
  expect(result.current.entries[0]?.turns[0]?.response).toBeUndefined();
  expect(result.current.conversation.turns[0]?.unavailable).toBe(true);
  unsubscribe();
  list.destroy();
  unmount();
  client.clear();
});
