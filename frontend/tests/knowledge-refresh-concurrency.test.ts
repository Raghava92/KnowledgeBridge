import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { refreshKnowledge } from '../src/features/knowledge/queries';

it('replaces a pre-upload initial roster read without cancelling or invalidating chat', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  let added = false;
  let release!: () => void;
  let reads = 0;
  let aborted = false;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const observer = new QueryObserver(client, {
    queryKey: ['knowledge', 'user', 'list'],
    queryFn: async ({ signal }) => {
      reads++;
      const snapshot = added ? ['original', 'new-source'] : ['original'];
      if (!added) {
        signal.addEventListener('abort', () => {
          aborted = true;
        });
        await gate;
      }
      return snapshot;
    },
  });
  const unsubscribe = observer.subscribe(() => {});
  await vi.waitFor(() => expect(reads).toBe(1));
  client.setQueryData(['ask', 'user', 'previous'], { response: 'existing evidence' });
  const invalidate = vi.fn();
  added = true;
  const refresh = refreshKnowledge(client, invalidate, 'addition');
  release();
  await refresh;
  expect(aborted).toBe(true);
  expect(reads).toBe(2);
  expect(client.getQueryData(['knowledge', 'user', 'list'])).toEqual(['original', 'new-source']);
  expect(client.getQueryData(['ask', 'user', 'previous'])).toEqual({
    response: 'existing evidence',
  });
  expect(invalidate).not.toHaveBeenCalled();
  unsubscribe();
  observer.destroy();
  client.clear();
});

it('cancels sensitive reads and removes source snapshots before refreshing independent areas together', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const cancelled: string[] = [];
  const pending = (area: string) =>
    client
      .fetchQuery({
        queryKey: [area, 'user', 'pending'],
        queryFn: ({ signal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener('abort', () => {
              cancelled.push(area);
              reject(new Error('cancelled'));
            }),
          ),
      })
      .catch(() => undefined);
  const reads = ['ask', 'knowledge', 'productivity'].map(pending);
  client.setQueryData(['knowledge', 'user', 'item', 'source'], { content: 'old evidence' });
  client.setQueryData(['productivity', 'user', 'source', 'source'], { notes: 'old review' });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started: string[] = [];
  const areas = ['knowledge', 'entities', 'trash', 'productivity', 'usage'];
  const observers = areas.map(
    (area) =>
      new QueryObserver(client, {
        queryKey: [area, 'user', 'list'],
        initialData: [],
        staleTime: Infinity,
        queryFn: async () => {
          expect(cancelled).toHaveLength(3);
          expect(client.getQueryData(['knowledge', 'user', 'item', 'source'])).toBeUndefined();
          expect(client.getQueryData(['productivity', 'user', 'source', 'source'])).toBeUndefined();
          started.push(area);
          await gate;
          return [];
        },
      }),
  );
  const subscriptions = observers.map((observer) => observer.subscribe(() => {}));
  const invalidate = vi.fn();
  const refresh = refreshKnowledge(client, invalidate);
  await vi.waitFor(() => expect(started).toHaveLength(areas.length));
  expect(invalidate).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([refresh, ...reads]);
  subscriptions.forEach((unsubscribe) => unsubscribe());
  observers.forEach((observer) => observer.destroy());
  client.clear();
});
