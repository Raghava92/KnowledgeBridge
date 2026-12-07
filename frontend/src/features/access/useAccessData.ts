import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import type { AccessGroup, AccessUser } from '../../services/accessService';
import { useSession } from '../auth/SessionProvider';

/** People and groups are shared by several tabs; every mutation refreshes both through {@link useRefreshAccess}. */
export function useAccessData() {
  const { access } = useServices();
  const { user } = useSession();
  const enabled = Boolean(access) && user?.role === 'ADMIN';
  const users = useQuery<AccessUser[], ServiceError>({
    queryKey: ['access-users', user?.id],
    enabled,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      access ? access.users(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const groups = useQuery<AccessGroup[], ServiceError>({
    queryKey: ['access-groups', user?.id],
    enabled,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      access ? access.groups(signal) : Promise.reject(new ServiceError('unavailable')),
    // While a new group's search source is set up in the background, check every few seconds until it is ready.
    refetchInterval: (query) =>
      query.state.data?.some((group) => group.preparing) ? 4_000 : false,
  });
  return { access, me: user, users, groups };
}

const accessKeys = [
  'access-users',
  'access-groups',
  'access-members',
  'access-audit',
  'access-trash',
  'access-health',
];

/** Marks every access list stale and refetches it, even lists nobody is looking at (the Trash tab), so they are current when opened. */
export async function refreshAccessQueries(client: QueryClient) {
  await Promise.all(
    accessKeys.map((key) => client.invalidateQueries({ queryKey: [key], refetchType: 'all' })),
  );
}

export function useRefreshAccess() {
  const client = useQueryClient();
  return () => refreshAccessQueries(client);
}
