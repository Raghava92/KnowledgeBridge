import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { refreshAccessQueries } from '../src/features/access/useAccessData';
import { refreshKnowledge } from '../src/features/knowledge/queries';

/** A list nobody is looking at must still be current the moment it opens, so each refresh has to reach it. */
async function watch(client: QueryClient, key: readonly unknown[]) {
  let calls = 0;
  await client.prefetchQuery({ queryKey: key, queryFn: () => ++calls, staleTime: 60_000 });
  return () => calls;
}

describe('lists refresh after a change, including the ones that are not on screen', () => {
  it('refetches the access lists and the Trash tab after a person or group is trashed', async () => {
    const client = new QueryClient();
    const trash = await watch(client, ['access-trash', 1]);
    const groups = await watch(client, ['access-groups', 1]);
    const users = await watch(client, ['access-users', 1]);
    expect([trash(), groups(), users()]).toEqual([1, 1, 1]);
    await refreshAccessQueries(client);
    expect([trash(), groups(), users()]).toEqual([2, 2, 2]);
  });

  it('refetches the knowledge list and its Trash after knowledge is added or changed', async () => {
    const client = new QueryClient();
    const list = await watch(client, ['knowledge', 1, 'list']);
    const trash = await watch(client, ['trash', 1]);
    await refreshKnowledge(client, () => undefined, 'addition');
    expect([list(), trash()]).toEqual([2, 2]);
    await refreshKnowledge(client, () => undefined, 'mutation');
    expect([list(), trash()]).toEqual([3, 3]);
  });
});
