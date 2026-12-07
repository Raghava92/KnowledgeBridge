import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import {
  emptyConversation,
  QueryHistoryProvider,
  useQueryHistory,
} from '../src/features/ask/QueryHistory';
import { PersonalizationProvider } from '../src/app/PersonalizationProvider';
import { answerFixture, sourceFixture } from './workspace-fixtures';

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <PersonalizationProvider userId="revision-tests">
        <QueryHistoryProvider>{children}</QueryHistoryProvider>
      </PersonalizationProvider>
    </QueryClientProvider>
  );
  const hook = renderHook(useQueryHistory, { wrapper });
  const chat = {
    ...emptyConversation(),
    turns: [
      {
        id: 'preceding',
        input: { question: 'Earlier question', mode: 'search' as const },
        response: answerFixture,
      },
      {
        id: 'removed',
        input: { question: 'Deleted question', mode: 'search' as const },
        deleted: true,
      },
      {
        id: 'edited',
        input: {
          question: 'Original question',
          mode: 'synthesis' as const,
          modelId: 'approved-model',
          entitySearch: false,
        },
        response: answerFixture,
      },
      {
        id: 'later',
        input: { question: 'Later question', mode: 'search' as const },
        response: answerFixture,
      },
    ],
  };
  act(() => hook.result.current.setConversation(chat));
  return { client, ...hook };
}

describe('Chat revisions', () => {
  it('retires only changed-source responses and undo snapshots, and rejects pending late completions', () => {
    const { result } = setup();
    const changed = {
      kind: 'search' as const,
      sources: [{ ...sourceFixture, id: 'changed-source' }],
    };
    act(() =>
      result.current.setConversation({
        ...emptyConversation(),
        turns: [
          {
            id: 'unrelated',
            input: { question: 'Report', mode: 'search' },
            response: answerFixture,
            revisions: [
              { id: 'old-edit', input: { question: 'Hair', mode: 'search' }, response: changed },
            ],
          },
          { id: 'affected', input: { question: 'Hair', mode: 'search' }, response: changed },
          { id: 'pending', input: { question: 'Unknown sources', mode: 'search' } },
        ],
      }),
    );
    act(() => result.current.invalidateEvidence(['changed-source']));
    expect(result.current.conversation.turns[0]?.response).toEqual(answerFixture);
    expect(result.current.entries[0]?.turns[0]?.response).toEqual(answerFixture);
    expect(result.current.conversation.turns[0]?.revisions?.[0]?.response).toBeUndefined();
    expect(result.current.conversation.turns[1]?.response).toBeUndefined();
    expect(result.current.conversation.turns[1]?.unavailable).toBe(true);
    act(() => result.current.complete('pending', changed));
    expect(result.current.conversation.turns[2]?.response).toBeUndefined();
    act(() => result.current.undoEdit('unrelated'));
    expect(result.current.conversation.turns[0]?.unavailable).toBe(true);
    expect(result.current.conversation.turns[0]?.response).toBeUndefined();
    act(() => result.current.invalidateEvidence());
    expect(result.current.entries[0]?.turns[0]?.response).toBeUndefined();
  });
  it('clears undo evidence even when its query cache has been removed', () => {
    const { result, client } = setup();
    act(() => result.current.editQuestion('edited', 'Modified question'));
    const id = result.current.conversation.historyId ?? '';
    client.clear();
    act(() => result.current.invalidateEvidence());
    act(() => result.current.undoEdit(id));
    expect(result.current.conversation.turns[2]?.response).toBeUndefined();
    expect(result.current.entries[0]?.turns[2]?.response).toBeUndefined();
  });
  it('preserves mode/model/retrieval flags and uses preceding questions only', () => {
    const { result } = setup();
    act(() => result.current.editQuestion('edited', 'Modified question'));
    expect(result.current.conversation.submitted).toEqual({
      question: 'Modified question',
      mode: 'synthesis',
      modelId: 'approved-model',
      entitySearch: false,
      conversationId: result.current.conversation.id,
      previousQuestions: ['Earlier question'],
    });
    expect(result.current.conversation.turns.map((turn) => turn.input.question)).toEqual([
      'Earlier question',
      'Deleted question',
      'Modified question',
      'Later question',
    ]);
    expect(result.current.conversation.turns[2]?.response).toBeUndefined();
    expect(result.current.conversation.turns[2]?.revisions?.[0]?.response).toEqual(answerFixture);
  });

  it('supports repeated edits and ignores late completions after undo', () => {
    const { result } = setup();
    act(() => result.current.editQuestion('edited', 'First edit'));
    const firstId = result.current.conversation.historyId ?? '';
    act(() => result.current.complete(firstId, answerFixture));
    act(() => result.current.editQuestion(firstId, 'Second edit'));
    const secondId = result.current.conversation.historyId ?? '';
    act(() => result.current.undoEdit(secondId));
    act(() =>
      result.current.complete(secondId, { kind: 'gap', message: 'Late secret', sources: [] }),
    );
    expect(result.current.conversation.submitted).toBeNull();
    expect(result.current.conversation.turns[2]?.input.question).toBe('First edit');
    expect(result.current.conversation.turns[2]?.response).toEqual(answerFixture);
    act(() => result.current.undoEdit(firstId));
    expect(result.current.conversation.turns[2]?.input.question).toBe('Original question');
    expect(result.current.conversation.turns[2]?.response).toEqual(answerFixture);
    expect(result.current.entries[0]?.turns[2]?.input.question).toBe('Original question');
  });

  it('clears current and undo evidence on knowledge/access invalidation', async () => {
    const { result, client } = setup();
    act(() => result.current.editQuestion('edited', 'First edit'));
    const editId = result.current.conversation.historyId ?? '';
    act(() => result.current.complete(editId, answerFixture));
    client.setQueryData(['knowledge'], []);
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['knowledge'] });
    });
    expect(result.current.conversation.turns[2]?.response).toBeUndefined();
    expect(result.current.conversation.turns[2]?.revisions?.[0]?.response).toBeUndefined();
    expect(result.current.entries[0]?.turns[2]?.revisions?.[0]?.response).toBeUndefined();
    act(() => result.current.undoEdit(editId));
    expect(result.current.conversation.turns[2]?.input.question).toBe('Original question');
    expect(result.current.conversation.turns[2]?.response).toBeUndefined();
    expect(result.current.conversation.turns[2]?.unavailable).toBe(true);
  });
});
