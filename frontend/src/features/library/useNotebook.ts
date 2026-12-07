import { useQuery } from '@tanstack/react-query';
import type { ConversationTurn } from '../ask/QueryHistory';
import type { AIModel } from '../../services/modelService';
import type { ServiceError } from '../../services/errors';
import type { LibraryInput, LibraryItem } from '../../services/libraryService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { sameQuestion, useLibrary } from './useLibrary';

/** The writable fields of a saved item, so one field can change while the rest stays as it is. */
export function itemInput(item: LibraryItem, patch: Partial<LibraryInput> = {}): LibraryInput {
  return {
    kind: item.kind,
    title: item.title,
    body: item.body,
    ...(item.mode ? { mode: item.mode } : {}),
    ...(item.tone ? { tone: item.tone } : {}),
    ...(item.modelId ? { modelId: item.modelId } : {}),
    ...(item.note ? { note: item.note } : {}),
    ...(item.content !== null && item.content !== undefined ? { content: item.content } : {}),
    ...(item.highlights ? { highlights: item.highlights } : {}),
    ...patch,
  };
}

/**
 * One chat turn as a Notebook entry: the question with its whole answer. It is saved the first time it is bookmarked,
 * highlighted or quoted, and the same question is only ever kept once.
 */
export function useNotebookEntry(turn: ConversationTurn) {
  const input = turn.input;
  const library = useLibrary('bookmark');
  const { models } = useServices();
  const { user } = useSession();
  const catalog = useQuery<AIModel[], ServiceError>({
    queryKey: ['models', user?.id],
    queryFn: ({ signal }) => (models ? models.list(signal) : Promise.resolve([])),
    staleTime: 60_000,
    enabled: Boolean(models && user),
  });
  const saved = library.items.data?.find((item) => sameQuestion(item.body, input.question));

  function snapshot() {
    const result = turn.response;
    if (!result || turn.deleted || turn.responseDeleted || turn.unavailable) return undefined;
    const modelId = result.request?.modelId ?? input.modelId ?? null;
    const modelLabel = catalog.data?.find((model) => model.id === modelId)?.name ?? null;
    return {
      answeredAt: new Date().toISOString(),
      cached: result.cached?.state ?? 'new',
      ...(result.cached?.at ? { cachedAt: result.cached.at } : {}),
      modelId,
      modelLabel,
      tone: input.mode === 'synthesis' ? (input.tone ?? null) : null,
      mode: input.mode,
      result,
    };
  }
  function create(extra: Partial<LibraryInput> = {}): Promise<LibraryItem> {
    const copy = snapshot();
    return library.add.mutateAsync({
      kind: 'bookmark',
      title: input.question.slice(0, 200),
      body: input.question,
      mode: input.mode,
      ...(input.tone ? { tone: input.tone } : {}),
      ...(input.modelId ? { modelId: input.modelId } : {}),
      ...(copy ? { snapshot: copy } : {}),
      ...extra,
    });
  }
  async function change(make: (item: LibraryItem | undefined) => Partial<LibraryInput>) {
    const patch = make(saved);
    if (saved) await library.update.mutateAsync({ id: saved.id, input: itemInput(saved, patch) });
    else await create(patch);
  }
  return {
    available: library.available,
    loading: library.items.isPending,
    saved,
    catalog: catalog.data,
    busy: library.add.isPending || library.update.isPending || library.remove.isPending,
    failure: library.add.error ?? library.update.error ?? library.remove.error,
    create,
    remove: () => (saved ? library.remove.mutateAsync(saved.id) : Promise.resolve()),
    highlight: (text: string) =>
      change((item) => ({
        highlights: [...new Set([...(item?.highlights ?? []), text])].slice(-100),
      })),
    quote: (text: string) =>
      change((item) => ({
        content:
          ((item?.content ?? '') ? (item?.content ?? '') + '\n\n' : '') +
          '> ' +
          text.replace(/\s+/g, ' ').trim() +
          '\n',
      })),
  };
}
