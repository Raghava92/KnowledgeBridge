import { z } from 'zod';
import {
  knowledgeMetadataSchema,
  knowledgeInputSchema,
  knowledgeItemSchema,
  knowledgeListItemSchema,
  knowledgePinSchema,
  queryInputSchema,
  queryResultSchema,
  validateKnowledgeFile,
} from '../domain/knowledge';
import type {
  KnowledgeMetadata,
  KnowledgeInput,
  KnowledgeItem,
  KnowledgeListItem,
  QueryInput,
  QueryResult,
} from '../domain/knowledge';
import { normalizeServiceError, ServiceError } from './errors';
import { parseResponse } from './httpClient';

const indexJobSchema = z.object({
  id: z.string(),
  status: z.enum(['queued', 'processing', 'failed', 'ready', 'superseded']),
  source_id: z.string().optional(),
  revision: z.number().int().optional(),
  action: z.enum(['upsert', 'remove']).optional(),
  attempts: z.number().int().nonnegative().optional(),
  error_code: z
    .string()
    .regex(/^[a-z0-9_-]{1,100}$/)
    .nullable()
    .optional(),
});
export type IndexStatus = { enabled: boolean; jobs: z.infer<typeof indexJobSchema>[] };
export interface KnowledgeService {
  probeIndex?(): Promise<void>;
  indexStatus?(signal?: AbortSignal): Promise<IndexStatus>;
  syncIndex?(): Promise<void>;
  query(input: QueryInput, signal?: AbortSignal): Promise<QueryResult>;
  list(signal?: AbortSignal): Promise<KnowledgeListItem[]>;
  get(id: string, signal?: AbortSignal): Promise<KnowledgeItem>;
  create(input: KnowledgeInput, requestId: string): Promise<KnowledgeItem>;
  upload(file: File, requestId: string, metadata?: KnowledgeMetadata): Promise<KnowledgeItem>;
  /** Opens an archive the browser cannot read (7z, tar.xz, tar.bz2) and returns its files as a ZIP. */
  expandArchive?(file: File, signal?: AbortSignal): Promise<Blob>;
  update(id: string, input: KnowledgeInput): Promise<KnowledgeItem>;
  retryIngestion(id: string): Promise<KnowledgeItem>;
  setLocked?(id: string, locked: boolean): Promise<void>;
  softDelete(id: string, pin: string): Promise<void>;
  restore(id: string, pin: string): Promise<void>;
  delete(id: string): Promise<void>;
}
export interface KnowledgeTransport {
  probeIndex?(): Promise<unknown>;
  indexStatus?(signal?: AbortSignal): Promise<unknown>;
  syncIndex?(): Promise<unknown>;
  query(input: QueryInput, signal?: AbortSignal): Promise<unknown>;
  // Return the authorized ADMIN roster, including locked metadata without content.
  // Local status/lock filters and counts describe this response only, never tenant-wide totals.
  list(signal?: AbortSignal): Promise<unknown>;
  get(id: string, signal?: AbortSignal): Promise<unknown>;
  create(input: KnowledgeInput, requestId: string): Promise<unknown>;
  upload(file: File, requestId: string, metadata?: KnowledgeMetadata): Promise<unknown>;
  expandArchive?(file: File, signal?: AbortSignal): Promise<Blob>;
  update(id: string, input: KnowledgeInput): Promise<unknown>;
  retryIngestion(id: string): Promise<unknown>;
  setLocked?(id: string, locked: boolean): Promise<void>;
  softDelete(id: string, pin: string): Promise<void>;
  restore(id: string, pin: string): Promise<void>;
  delete(id: string): Promise<void>;
}

async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw normalizeServiceError(error);
  }
}
function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ServiceError('validation');
  return result.data;
}
export function createKnowledgeService(transport: KnowledgeTransport): KnowledgeService {
  return {
    ...(transport.probeIndex
      ? {
          probeIndex: () =>
            boundary(async () => {
              parseResponse(
                z.object({ connected: z.literal(true) }),
                await transport.probeIndex!(),
              );
            }),
        }
      : {}),
    ...(transport.indexStatus
      ? {
          indexStatus: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                z.object({ enabled: z.boolean(), jobs: z.array(indexJobSchema) }),
                await transport.indexStatus!(signal),
              ),
            ),
        }
      : {}),
    ...(transport.syncIndex
      ? {
          syncIndex: () =>
            boundary(async () => {
              await transport.syncIndex!();
            }),
        }
      : {}),
    query: (value, signal) =>
      boundary(async () =>
        parseResponse(
          queryResultSchema,
          await transport.query(input(queryInputSchema, value), signal),
        ),
      ),
    list: (signal) =>
      boundary(async () =>
        parseResponse(z.array(knowledgeListItemSchema), await transport.list(signal)),
      ),
    get: (id, signal) =>
      boundary(async () => parseResponse(knowledgeItemSchema, await transport.get(id, signal))),
    create: (value, requestId) =>
      boundary(async () =>
        parseResponse(
          knowledgeItemSchema,
          await transport.create(input(knowledgeInputSchema, value), requestId),
        ),
      ),
    upload: (file, requestId, metadata) =>
      boundary(async () => {
        const problem = validateKnowledgeFile(file);
        if (problem) throw new ServiceError('validation', problem);
        return parseResponse(
          knowledgeItemSchema,
          await transport.upload(
            file,
            requestId,
            metadata ? input(knowledgeMetadataSchema, metadata) : undefined,
          ),
        );
      }),
    ...(transport.expandArchive
      ? {
          expandArchive: (file: File, signal?: AbortSignal) =>
            boundary(() => transport.expandArchive!(file, signal)),
        }
      : {}),
    update: (id, value) =>
      boundary(async () =>
        parseResponse(
          knowledgeItemSchema,
          await transport.update(id, input(knowledgeInputSchema, value)),
        ),
      ),
    retryIngestion: (id) =>
      boundary(async () => parseResponse(knowledgeItemSchema, await transport.retryIngestion(id))),
    ...(transport.setLocked
      ? {
          setLocked: (id: string, locked: boolean) =>
            boundary(() => {
              const validId = input(z.string().trim().min(1).max(200), id);
              const validLock = input(z.boolean(), locked);
              if (!transport.setLocked) throw new ServiceError('unavailable');
              return transport.setLocked(validId, validLock);
            }),
        }
      : {}),
    softDelete: (id, pin) =>
      boundary(() => transport.softDelete(id, input(knowledgePinSchema, pin))),
    restore: (id, pin) => boundary(() => transport.restore(id, input(knowledgePinSchema, pin))),
    delete: (id) => boundary(() => transport.delete(id)),
  };
}
