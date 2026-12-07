import { z } from 'zod';
import {
  duplicateCheckSchema,
  duplicateCompareSchema,
  duplicatesSchema,
  keptSchema,
} from '../domain/duplicates';
import type { DuplicateCheck, DuplicateCompare, Duplicates } from '../domain/duplicates';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

export interface DuplicateTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  keep(hash: string, keepId: string): Promise<unknown>;
  ignore(hash: string): Promise<void>;
  keepPair(keepId: string, otherId: string): Promise<void>;
  ignorePair(first: string, second: string): Promise<void>;
  compare(first: string, second: string, signal?: AbortSignal): Promise<unknown>;
  check(text: string): Promise<unknown>;
  checkFile(file: File): Promise<unknown>;
}

export interface DuplicateService {
  list(signal?: AbortSignal): Promise<Duplicates>;
  /** Keeps one document of the group and moves the rest to Trash; resolves with how many were moved. */
  keep(hash: string, keepId: string): Promise<number>;
  ignore(hash: string): Promise<void>;
  /** Keeps one of two near-duplicates and moves the other to Trash. */
  keepPair(keepId: string, otherId: string): Promise<void>;
  ignorePair(first: string, second: string): Promise<void>;
  /** The text of both documents, for a side-by-side comparison. */
  compare(first: string, second: string, signal?: AbortSignal): Promise<DuplicateCompare>;
  /** Before saving: stored documents with the same or nearly the same text. */
  check(text: string): Promise<DuplicateCheck>;
  checkFile(file: File): Promise<DuplicateCheck>;
}

const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);
const idSchema = z.string().min(1);

export function createDuplicateService(transport: DuplicateTransport): DuplicateService {
  async function boundary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw error instanceof z.ZodError
        ? new ServiceError('validation')
        : normalizeServiceError(error);
    }
  }
  return {
    list: (signal) =>
      boundary(async () => parseResponse(duplicatesSchema, await transport.list(signal))),
    keep: (hash, keepId) =>
      boundary(
        async () =>
          parseResponse(
            keptSchema,
            await transport.keep(hashSchema.parse(hash), idSchema.parse(keepId)),
          ).trashed,
      ),
    ignore: (hash) => boundary(() => transport.ignore(hashSchema.parse(hash))),
    keepPair: (keepId, otherId) =>
      boundary(() => transport.keepPair(idSchema.parse(keepId), idSchema.parse(otherId))),
    ignorePair: (first, second) =>
      boundary(() => transport.ignorePair(idSchema.parse(first), idSchema.parse(second))),
    compare: (first, second, signal) =>
      boundary(async () =>
        parseResponse(
          duplicateCompareSchema,
          await transport.compare(idSchema.parse(first), idSchema.parse(second), signal),
        ),
      ),
    check: (text) =>
      boundary(async () =>
        parseResponse(
          duplicateCheckSchema,
          await transport.check(z.string().max(1_000_000).parse(text)),
        ),
      ),
    checkFile: (file) =>
      boundary(async () => parseResponse(duplicateCheckSchema, await transport.checkFile(file))),
  };
}
