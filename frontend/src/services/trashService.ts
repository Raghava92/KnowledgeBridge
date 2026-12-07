import { z } from 'zod';
import { retentionDaysSchema, trashStateSchema } from '../domain/trash';
import type { TrashState } from '../domain/trash';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

export interface TrashTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  move(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  delete(id: string): Promise<void>;
  deleteFile(id: string, fileId: string): Promise<void>;
  empty(confirmation: 'DELETE'): Promise<void>;
  setRetention(days: number): Promise<unknown>;
  restoreFolder?(id: string): Promise<void>;
  deleteFolder?(id: string): Promise<void>;
}
export interface TrashService extends Omit<TrashTransport, 'list' | 'setRetention'> {
  list(signal?: AbortSignal): Promise<TrashState>;
  setRetention(days: number): Promise<TrashState>;
}
export function createTrashService(transport: TrashTransport): TrashService {
  const identifier = (id: string) => z.string().min(1).parse(id);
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
      boundary(async () => parseResponse(trashStateSchema, await transport.list(signal))),
    move: (id) => boundary(() => transport.move(identifier(id))),
    restore: (id) => boundary(() => transport.restore(identifier(id))),
    delete: (id) => boundary(() => transport.delete(identifier(id))),
    deleteFile: (id, fileId) =>
      boundary(() => transport.deleteFile(identifier(id), identifier(fileId))),
    empty: (confirmation) =>
      boundary(() => transport.empty(z.literal('DELETE').parse(confirmation))),
    ...(transport.restoreFolder
      ? { restoreFolder: (id: string) => boundary(() => transport.restoreFolder!(identifier(id))) }
      : {}),
    ...(transport.deleteFolder
      ? { deleteFolder: (id: string) => boundary(() => transport.deleteFolder!(identifier(id))) }
      : {}),
    setRetention: (days) =>
      boundary(async () =>
        parseResponse(
          trashStateSchema,
          await transport.setRetention(retentionDaysSchema.parse(days)),
        ),
      ),
  };
}
