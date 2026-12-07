import { z } from 'zod';
import { knowledgeTagSchema } from '../domain/knowledge';
import { normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

/** A knowledge folder as the server shows it; {@code items} counts the readable items directly inside it. */
export const folderSchema = z.object({
  id: z.string().uuid(),
  parentId: z.string().uuid().nullish(),
  name: z.string().min(1).max(120),
  description: z.string().max(500).nullish(),
  path: z.string(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  items: z.number().int().nonnegative(),
  entities: z.array(knowledgeTagSchema).optional(),
});
/** One folder; see {@link folderSchema}. */
export type Folder = z.infer<typeof folderSchema>;

/** A new or changed folder: a name without slashes, an optional parent and description. */
export const folderInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a folder name.')
    .max(120, 'Use 120 characters or fewer.')
    .refine((name) => !name.includes('/'), 'A folder name cannot contain a slash.'),
  parentId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  entities: z.array(knowledgeTagSchema).max(50).optional(),
});
/** Input for creating or changing a folder. */
export type FolderInput = z.infer<typeof folderInputSchema>;

/** Raw calls for knowledge folders. */
export interface FolderTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  create(input: FolderInput): Promise<unknown>;
  update(id: string, input: FolderInput): Promise<unknown>;
  remove(id: string): Promise<void>;
  ensurePath(path: string, parentId: string | null): Promise<unknown>;
  move(ids: string[], folderId: string | null): Promise<unknown>;
  merge?(id: string, targetId: string): Promise<unknown>;
}

/** Knowledge folders: everyone lists them; only admins change them (the server enforces it). */
export interface FolderService {
  list(signal?: AbortSignal): Promise<Folder[]>;
  create(input: FolderInput): Promise<Folder>;
  update(id: string, input: FolderInput): Promise<Folder>;
  remove(id: string): Promise<void>;
  /** Finds or creates each folder of "A/B/C" under {@code parentId}; used by folder uploads. */
  ensurePath(path: string, parentId: string | null): Promise<Folder>;
  /** Moves items into a folder; null moves them to the top level. Resolves to how many moved. */
  move(ids: string[], folderId: string | null): Promise<number>;
  /** Merges a folder into another (its items and subfolders move there, same-named subfolders combine); absent on older servers. */
  merge?(id: string, targetId: string): Promise<Folder>;
}

async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw normalizeServiceError(error);
  }
}

/** Validates input before sending and every response before returning it. */
export function createFolderService(transport: FolderTransport): FolderService {
  const valid = (input: FolderInput) => folderInputSchema.parse(input);
  return {
    list: (signal) =>
      boundary(async () => parseResponse(z.array(folderSchema), await transport.list(signal))),
    create: (input) =>
      boundary(async () => parseResponse(folderSchema, await transport.create(valid(input)))),
    update: (id, input) =>
      boundary(async () => parseResponse(folderSchema, await transport.update(id, valid(input)))),
    remove: (id) => boundary(() => transport.remove(id)),
    ensurePath: (path, parentId) =>
      boundary(async () => parseResponse(folderSchema, await transport.ensurePath(path, parentId))),
    move: (ids, folderId) =>
      boundary(
        async () =>
          parseResponse(z.object({ moved: z.number().int() }), await transport.move(ids, folderId))
            .moved,
      ),
    ...(transport.merge
      ? {
          merge: (id: string, targetId: string) =>
            boundary(async () =>
              parseResponse(
                folderSchema,
                await transport.merge!(
                  z.string().uuid().parse(id),
                  z.string().uuid().parse(targetId),
                ),
              ),
            ),
        }
      : {}),
  };
}

/** Folders keyed by parent ("" for the top level), each list sorted by name. */
export function foldersByParent(folders: Folder[]): Map<string, Folder[]> {
  const out = new Map<string, Folder[]>();
  for (const folder of folders) {
    const key = folder.parentId ?? '';
    const siblings = out.get(key);
    if (siblings) siblings.push(folder);
    else out.set(key, [folder]);
  }
  for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** Excludes selected folders and all descendants in linear time, including cyclic or unordered input. */
export function excludeFolderTrees(
  folders: readonly Folder[],
  selectedIds: readonly string[],
): Folder[] {
  const children = new Map<string, string[]>();
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const siblings = children.get(folder.parentId);
    if (siblings) siblings.push(folder.id);
    else children.set(folder.parentId, [folder.id]);
  }
  const blocked = new Set(selectedIds);
  const queue = [...blocked];
  for (let head = 0; head < queue.length; head++) {
    for (const id of children.get(queue[head]!) ?? []) {
      if (!blocked.has(id)) {
        blocked.add(id);
        queue.push(id);
      }
    }
  }
  return folders.filter((folder) => !blocked.has(folder.id));
}

/** The folder and its ancestors, root first. */
export function folderTrail(folders: Folder[], id: string | null | undefined): Folder[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const trail: Folder[] = [];
  const seen = new Set<string>();
  for (
    let at = id ? byId.get(id) : undefined;
    at && !seen.has(at.id);
    at = at.parentId ? byId.get(at.parentId) : undefined
  ) {
    seen.add(at.id);
    trail.unshift(at);
  }
  return trail;
}
