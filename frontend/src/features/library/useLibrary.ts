import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ServiceError } from '../../services/errors';
import { ServiceError as Failure } from '../../services/errors';
import type { LibraryInput, LibraryItem, LibraryKind } from '../../services/libraryService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';

/** The signed-in person's saved items of one kind. `available` is false when this workspace has no library service. */
export function useLibrary(kind: LibraryKind, trashed = false) {
  const { library } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const key = ['library', user?.id, kind, trashed];
  const items = useQuery<LibraryItem[], ServiceError>({
    queryKey: key,
    enabled: Boolean(library && user),
    staleTime: 15_000,
    queryFn: ({ signal }) => (library ? library.list(kind, signal, trashed) : Promise.resolve([])),
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['library', user?.id, kind] });
  const add = useMutation<LibraryItem, ServiceError, LibraryInput>({
    mutationFn: (input) =>
      library ? library.add(input) : Promise.reject(new Failure('unavailable')),
    onSuccess: refresh,
  });
  const update = useMutation<LibraryItem, ServiceError, { id: string; input: LibraryInput }>({
    mutationFn: ({ id, input }) =>
      library ? library.update(id, input) : Promise.reject(new Failure('unavailable')),
    onSuccess: refresh,
  });
  const remove = useMutation<void, ServiceError, string | { id: string; permanent: boolean }>({
    mutationFn: (target) =>
      library
        ? typeof target === 'string'
          ? library.remove(target)
          : library.remove(target.id, target.permanent)
        : Promise.reject(new Failure('unavailable')),
    onSuccess: refresh,
  });
  const restore = useMutation<void, ServiceError, string>({
    mutationFn: (id) =>
      library ? library.restore(id) : Promise.reject(new Failure('unavailable')),
    onSuccess: refresh,
  });
  return { available: Boolean(library), items, add, update, remove, restore };
}

export function sameQuestion(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Where a saved question or prompt is opened: the chat, with the question filled in and ready to send. */
export function askLink(item: {
  body: string;
  mode?: string | null | undefined;
  tone?: string | null | undefined;
  modelId?: string | null | undefined;
}): string {
  const params = new URLSearchParams({ ask: item.body });
  if (item.mode) params.set('mode', item.mode);
  if (item.tone) params.set('tone', item.tone);
  if (item.modelId) params.set('model', item.modelId);
  return '/?' + params.toString();
}
