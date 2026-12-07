import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { KnowledgeItem } from '../../domain/knowledge';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { useQueryHistory } from '../ask/QueryHistory';

export function useKnowledgeItem(id: string, refreshOnOpen = false) {
  const { knowledge } = useServices();
  const { user } = useSession();
  return useQuery<KnowledgeItem, ServiceError>({
    queryKey: ['knowledge', user?.id, 'item', id],
    queryFn: ({ signal }) => knowledge.get(id, signal),
    enabled: Boolean(id && user),
    ...(refreshOnOpen ? { refetchOnMount: 'always' as const } : {}),
    refetchInterval: (query) =>
      query.state.status !== 'error' &&
      ['pending', 'processing'].includes(query.state.data?.status ?? '')
        ? 2000
        : false,
    refetchIntervalInBackground: false,
  });
}
export function useRefreshKnowledge() {
  const client = useQueryClient();
  const { invalidateEvidence } = useQueryHistory();
  return (change: KnowledgeChange = 'mutation') =>
    refreshKnowledge(client, invalidateEvidence, change);
}

type KnowledgeChange = 'addition' | 'mutation' | { sourceIds: readonly string[] };
// Cancel sensitive reads and retire old evidence before starting independent refreshes.
export async function refreshKnowledge(
  client: QueryClient,
  invalidateEvidence: (sourceIds?: readonly string[]) => void,
  change: KnowledgeChange = 'mutation',
) {
  if (change === 'addition') {
    // New source IDs do not revoke existing evidence. Refetch without emitting
    // access-change invalidation events or resubmitting historical questions.
    const areas = [
      'knowledge',
      'entities',
      'trash',
      'productivity',
      'usage',
      'metadata',
      'metadata-recent',
      'scope-knowledge-files',
    ];
    await Promise.all(areas.map((area) => client.cancelQueries({ queryKey: [area] })));
    await Promise.all(
      areas.map((area) => client.refetchQueries({ queryKey: [area], type: 'all' })),
    );
    return;
  }
  invalidateEvidence(typeof change === 'object' ? change.sourceIds : undefined);
  await Promise.all(
    ['ask', 'knowledge', 'productivity'].map((area) => client.cancelQueries({ queryKey: [area] })),
  );
  client.removeQueries({ queryKey: ['ask'] });
  client.removeQueries({
    predicate: (query) => query.queryKey[0] === 'knowledge' && query.queryKey[2] === 'item',
  });
  client.removeQueries({
    predicate: (query) => query.queryKey[0] === 'productivity' && query.queryKey[2] === 'source',
  });
  // Refetch avoids the QueryHistory subscriber's blanket invalidation event:
  // evidence retirement above already has the authoritative changed-source IDs.
  const areas = [
    'knowledge',
    'entities',
    'trash',
    'productivity',
    'usage',
    'metadata',
    'metadata-recent',
    'scope-knowledge-files',
  ];
  await Promise.all(areas.map((area) => client.cancelQueries({ queryKey: [area] })));
  await Promise.all(areas.map((area) => client.refetchQueries({ queryKey: [area], type: 'all' })));
}
