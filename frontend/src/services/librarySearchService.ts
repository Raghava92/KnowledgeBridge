import { z } from 'zod';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

/** Marks the server puts around each matched word in an excerpt (Unicode private-use characters). */
export const MARK_START = '';
export const MARK_END = '';

export const libraryHitSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(500),
  type: z.string().max(40),
  accessGroup: z.string().max(64),
  createdAt: z.string().datetime({ offset: true }),
  excerpt: z.string().max(5000).nullish(),
});
export type LibraryHit = z.infer<typeof libraryHitSchema>;
export const libraryPageSchema = z.object({
  total: z.number().int().min(0),
  page: z.number().int().min(0),
  size: z.number().int().min(1).max(100),
  items: z.array(libraryHitSchema).max(100),
});
export type LibraryPage = z.infer<typeof libraryPageSchema>;

export interface LibrarySearchTransport {
  search(q: string, page: number, size: number, signal?: AbortSignal): Promise<unknown>;
}

/** Ranked, paged search inside every document's text, done by the server (large libraries never load in full). */
export interface LibrarySearchService {
  search(q: string, page: number, size: number, signal?: AbortSignal): Promise<LibraryPage>;
}

export function createLibrarySearchService(
  transport: LibrarySearchTransport,
): LibrarySearchService {
  return {
    search: async (q, page, size, signal) => {
      try {
        const words = z.string().max(300).parse(q);
        return parseResponse(
          libraryPageSchema,
          await transport.search(
            words,
            Math.max(0, page),
            Math.min(100, Math.max(1, size)),
            signal,
          ),
        );
      } catch (error) {
        throw error instanceof z.ZodError
          ? new ServiceError('validation')
          : normalizeServiceError(error);
      }
    },
  };
}

/** Splits an excerpt into plain and matched parts, so the page can show matches without parsing any markup. */
export function excerptParts(excerpt: string): Array<{ text: string; match: boolean }> {
  const parts: Array<{ text: string; match: boolean }> = [];
  for (const [index, piece] of excerpt.split(MARK_START).entries()) {
    if (index === 0) {
      if (piece) parts.push({ text: piece.replaceAll(MARK_END, ''), match: false });
      continue;
    }
    const end = piece.indexOf(MARK_END);
    const matched = end < 0 ? piece : piece.slice(0, end);
    const rest = end < 0 ? '' : piece.slice(end + 1).replaceAll(MARK_END, '');
    if (matched) parts.push({ text: matched, match: true });
    if (rest) parts.push({ text: rest, match: false });
  }
  return parts;
}
