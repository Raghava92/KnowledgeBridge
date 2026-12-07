import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';
import { chatResultSchema } from '../domain/knowledge';

export const libraryKindSchema = z.enum(['bookmark', 'prompt', 'note']);
export type LibraryKind = z.infer<typeof libraryKindSchema>;
export const libraryItemSchema = z.object({
  id: z.string().min(1).max(100),
  kind: libraryKindSchema,
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(2000),
  mode: z.enum(['search', 'synthesis']).nullish(),
  tone: z.string().max(40).nullish(),
  modelId: z.string().max(200).nullish(),
  note: z.string().max(1000).nullish(),
  createdAt: z.string().min(1),
  snapshot: z.record(z.string(), z.unknown()).nullish(),
  content: z.string().max(200_000).nullish(),
  highlights: z.array(z.string().max(300)).max(100).nullish(),
  updatedAt: z.string().nullish(),
  deletedAt: z.string().nullish(),
  preview: z.string().nullish(),
  hasSnapshot: z.boolean().nullish(),
});
export type LibraryItem = z.infer<typeof libraryItemSchema>;
export const libraryInputSchema = z.object({
  kind: libraryKindSchema,
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(2000),
  mode: z.enum(['search', 'synthesis']).optional(),
  tone: z.string().trim().max(40).optional(),
  modelId: z.string().trim().max(200).optional(),
  note: z.string().trim().max(1000).optional(),
  snapshot: z.record(z.string(), z.unknown()).optional(),
  content: z.string().max(200_000).optional(),
  highlights: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
});
export type LibraryInput = z.infer<typeof libraryInputSchema>;

/** What a bookmark remembers about the answer: the whole response with its citations and the facts shown in history. */
export const bookmarkSnapshotSchema = z.object({
  answeredAt: z.string().min(1).max(64),
  cached: z.enum(['new', 'saved']).optional(),
  cachedAt: z.string().max(64).nullish(),
  modelId: z.string().max(200).nullish(),
  modelLabel: z.string().max(200).nullish(),
  tone: z.string().max(40).nullish(),
  mode: z.enum(['search', 'synthesis']).optional(),
  result: chatResultSchema,
});
export type BookmarkSnapshot = z.infer<typeof bookmarkSnapshotSchema>;
/** The saved answer of a bookmark, or null for older bookmarks (a question only) and anything that no longer reads cleanly. */
export function readSnapshot(item: {
  snapshot?: Record<string, unknown> | null | undefined;
}): BookmarkSnapshot | null {
  const parsed = bookmarkSnapshotSchema.safeParse(item.snapshot);
  return parsed.success ? parsed.data : null;
}

/** A person's own bookmarks (a question to ask again) and reusable prompts. */
export interface LibraryService {
  /** `trashed` lists what was removed (notes and saved answers wait in Trash before they are deleted for good). */
  list(kind: LibraryKind, signal?: AbortSignal, trashed?: boolean): Promise<LibraryItem[]>;
  add(input: LibraryInput): Promise<LibraryItem>;
  /** One item whole, including the saved answer that lists leave out. */
  get(id: string, signal?: AbortSignal): Promise<LibraryItem>;
  update(id: string, input: LibraryInput): Promise<LibraryItem>;
  /** Moves a note or saved answer to Trash; `permanent` deletes one that is already in Trash. Prompts are removed at once. */
  remove(id: string, permanent?: boolean): Promise<void>;
  restore(id: string): Promise<void>;
}
export interface LibraryTransport {
  list(kind: LibraryKind, signal?: AbortSignal, trashed?: boolean): Promise<unknown>;
  add(input: LibraryInput): Promise<unknown>;
  get(id: string, signal?: AbortSignal): Promise<unknown>;
  update(id: string, input: LibraryInput): Promise<unknown>;
  remove(id: string, permanent?: boolean): Promise<void>;
  restore(id: string): Promise<void>;
}

function valid<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ServiceError('validation');
  return parsed.data;
}
async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new ServiceError(normalizeServiceError(error).code);
  }
}

export function createLibraryService(transport: LibraryTransport): LibraryService {
  return {
    list: (kind, signal, trashed) =>
      boundary(async () =>
        parseResponse(
          z.array(libraryItemSchema).max(500),
          await transport.list(valid(libraryKindSchema, kind), signal, trashed === true),
        ),
      ),
    add: (input) =>
      boundary(async () =>
        parseResponse(libraryItemSchema, await transport.add(valid(libraryInputSchema, input))),
      ),
    get: (id, signal) =>
      boundary(async () =>
        parseResponse(
          libraryItemSchema,
          await transport.get(valid(z.string().min(1).max(100), id), signal),
        ),
      ),
    update: (id, input) =>
      boundary(async () =>
        parseResponse(
          libraryItemSchema,
          await transport.update(
            valid(z.string().min(1).max(100), id),
            valid(libraryInputSchema, input),
          ),
        ),
      ),
    remove: (id, permanent) =>
      boundary(() => transport.remove(valid(z.string().min(1).max(100), id), permanent === true)),
    restore: (id) => boundary(() => transport.restore(valid(z.string().min(1).max(100), id))),
  };
}

/** Demo mode keeps items in this browser only, per signed-in person. Storage problems never break the page. */
export function createDemoLibrary(currentUserId: () => string | null): LibraryService {
  const key = () => 'kb-library-' + (currentUserId() ?? 'anonymous');
  const read = (): LibraryItem[] => {
    try {
      const parsed = z
        .array(libraryItemSchema)
        .safeParse(JSON.parse(window.localStorage.getItem(key()) ?? '[]'));
      return parsed.success ? parsed.data : [];
    } catch {
      return [];
    }
  };
  const write = (items: LibraryItem[]) => {
    try {
      window.localStorage.setItem(key(), JSON.stringify(items.slice(0, 1000)));
    } catch {
      /* storage unavailable: items last for this page only */
    }
  };
  const memory: { items: LibraryItem[] | null } = { items: null };
  const load = () => memory.items ?? (memory.items = read());
  const save = (items: LibraryItem[]) => {
    memory.items = items;
    write(items);
  };
  const build = (id: string, input: LibraryInput, createdAt: string): LibraryItem => ({
    id,
    kind: input.kind,
    title: input.title,
    body: input.body,
    mode: input.mode ?? null,
    tone: input.tone ?? null,
    modelId: input.modelId ?? null,
    note: input.note ?? null,
    snapshot: input.snapshot ?? null,
    content: input.content ?? null,
    highlights: input.highlights ?? null,
    updatedAt: new Date().toISOString(),
    createdAt,
  });
  return {
    list: async (kind, _signal, trashed) =>
      load()
        .filter((item) => item.kind === kind && Boolean(item.deletedAt) === (trashed === true))
        .sort((a, b) =>
          trashed
            ? (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')
            : (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt),
        ),
    add: async (raw) => {
      const input = valid(libraryInputSchema, raw);
      const same =
        input.kind === 'bookmark'
          ? load().find(
              (item) =>
                item.kind === 'bookmark' &&
                !item.deletedAt &&
                item.body.toLowerCase() === input.body.toLowerCase(),
            )
          : undefined;
      if (same) {
        if (!input.snapshot) return same;
        const refreshed = { ...same, snapshot: input.snapshot };
        save(load().map((item) => (item.id === same.id ? refreshed : item)));
        return refreshed;
      }
      if (load().filter((item) => item.kind === input.kind && !item.deletedAt).length >= 500)
        throw new ServiceError('validation', 'library-full');
      const created = build(crypto.randomUUID(), input, new Date().toISOString());
      save([created, ...load()]);
      return created;
    },
    get: async (id) => {
      const found = load().find((item) => item.id === id);
      if (!found) throw new ServiceError('not-found');
      return found;
    },
    update: async (id, raw) => {
      const input = valid(libraryInputSchema, raw);
      const existing = load().find((item) => item.id === id);
      if (!existing) throw new ServiceError('not-found');
      const updated = build(
        id,
        {
          ...input,
          content: input.content ?? existing.content ?? undefined,
          highlights: input.highlights ?? existing.highlights ?? undefined,
          snapshot: input.snapshot ?? existing.snapshot ?? undefined,
        },
        existing.createdAt,
      );
      save(load().map((item) => (item.id === id ? updated : item)));
      return updated;
    },
    remove: async (id, permanent) => {
      const item = load().find((entry) => entry.id === id);
      if (!item) throw new ServiceError('not-found');
      if (item.kind === 'prompt' || permanent) {
        if (item.kind !== 'prompt' && !item.deletedAt) throw new ServiceError('not-found');
        save(load().filter((entry) => entry.id !== id));
        return;
      }
      save(
        load().map((entry) =>
          entry.id === id ? { ...entry, deletedAt: new Date().toISOString() } : entry,
        ),
      );
    },
    restore: async (id) => {
      const item = load().find((entry) => entry.id === id && entry.deletedAt);
      if (!item) throw new ServiceError('not-found');
      save(
        load().map((entry) =>
          entry.id === id
            ? { ...entry, deletedAt: null, updatedAt: new Date().toISOString() }
            : entry,
        ),
      );
    },
  };
}
