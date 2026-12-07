import { normalizeServiceError } from '../../services/errors';
import type { WorkspacePerson, SourceReview, KnowledgeRequest } from '../../domain/productivity';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import type { ServiceError } from '../../services/errors';
/** People, source reviews and knowledge requests, each loaded only when the page asks for it. */
export function useProductivity(areas: ReadonlyArray<'reviews' | 'requests'>) {
  const { productivity: service } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const enabled = Boolean(service && user);
  const people = useQuery<WorkspacePerson[], ServiceError>({
    queryKey: ['productivity', user?.id, 'people'],
    queryFn: ({ signal }) => service!.people(signal),
    enabled: enabled && (areas.includes('reviews') || areas.includes('requests')),
  });
  const reviews = useQuery<SourceReview[], ServiceError>({
    queryKey: ['productivity', user?.id, 'reviews'],
    queryFn: ({ signal }) => service!.reviews(signal),
    enabled: enabled && areas.includes('reviews'),
  });
  const requests = useQuery<KnowledgeRequest[], ServiceError>({
    queryKey: ['productivity', user?.id, 'requests'],
    queryFn: ({ signal }) => service!.requests(signal),
    enabled: enabled && areas.includes('requests'),
  });
  const change = useMutation<void, ServiceError, () => Promise<unknown>>({
    mutationFn: async (operation) => {
      try {
        await operation();
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['productivity', user?.id] });
    },
    retry: false,
  });
  return { service, user, people, reviews, requests, change };
}
