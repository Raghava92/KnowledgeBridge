import { z } from 'zod';
import { entitySchema, entityChoiceSchema } from '../domain/entities';
import type { Entity, EntityChoice } from '../domain/entities';
import { parseResponse } from './httpClient';
import { normalizeServiceError } from './errors';

export interface EntityService {
  forSource(id: string, signal?: AbortSignal): Promise<Entity[]>;
  /** Every entity a question can be tagged with (# in the chat box); empty where the backend has no list. */
  choices(signal?: AbortSignal): Promise<EntityChoice[]>;
}
interface EntityTransport {
  forSource(id: string, signal?: AbortSignal): Promise<unknown>;
  choices?(signal?: AbortSignal): Promise<unknown>;
}
export function createEntityService(transport: EntityTransport): EntityService {
  async function read<T>(schema: z.ZodType<T>, operation: () => Promise<unknown>) {
    try {
      return parseResponse(schema, await operation());
    } catch (error) {
      throw normalizeServiceError(error);
    }
  }
  return {
    forSource: (id, signal) => read(z.array(entitySchema), () => transport.forSource(id, signal)),
    choices: (signal) =>
      transport.choices
        ? read(z.array(entityChoiceSchema), () => transport.choices!(signal))
        : Promise.resolve([]),
  };
}
