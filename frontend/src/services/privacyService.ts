import { z } from 'zod';
import {
  classificationSchema,
  erasedSchema,
  folderLevelSchema,
  policyDocumentSchema,
  policyModelSchema,
  policyPersonSchema,
} from '../domain/privacy';
import type { Classification, PolicyDocument, PolicyModel, PolicyPerson } from '../domain/privacy';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

export interface PrivacyTransport {
  documents(signal?: AbortSignal): Promise<unknown>;
  setDocument(id: string, classification: Classification): Promise<unknown>;
  setFolder(id: string, classification: Classification): Promise<unknown>;
  models(signal?: AbortSignal): Promise<unknown>;
  setModel(id: string, zeroRetention: boolean): Promise<unknown>;
  people(signal?: AbortSignal): Promise<unknown>;
  exportPerson(id: number): Promise<unknown>;
  erasePerson(id: number, confirm: string): Promise<unknown>;
}

export interface PrivacyService {
  documents(signal?: AbortSignal): Promise<PolicyDocument[]>;
  setDocument(id: string, classification: Classification): Promise<void>;
  /** Gives every item in the folder and its subfolders one level; returns how many items that was. */
  setFolder(id: string, classification: Classification): Promise<number>;
  models(signal?: AbortSignal): Promise<PolicyModel[]>;
  setModel(id: string, zeroRetention: boolean): Promise<void>;
  people(signal?: AbortSignal): Promise<PolicyPerson[]>;
  /** The person's data as formatted JSON text, ready to save as a file. */
  exportPerson(id: number): Promise<string>;
  /** Returns how many rows of each kind were deleted or made anonymous. */
  erasePerson(id: number, confirm: string): Promise<Record<string, number>>;
}

export function createPrivacyService(transport: PrivacyTransport): PrivacyService {
  async function boundary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw error instanceof z.ZodError
        ? new ServiceError('validation')
        : normalizeServiceError(error);
    }
  }
  const uuid = z.string().uuid();
  const personId = z.number().int().positive();
  return {
    documents: (signal) =>
      boundary(async () =>
        parseResponse(z.array(policyDocumentSchema), await transport.documents(signal)),
      ),
    setDocument: (id, classification) =>
      boundary(async () => {
        await transport.setDocument(uuid.parse(id), classificationSchema.parse(classification));
      }),
    setFolder: (id, classification) =>
      boundary(
        async () =>
          parseResponse(
            folderLevelSchema,
            await transport.setFolder(uuid.parse(id), classificationSchema.parse(classification)),
          ).updated,
      ),
    models: (signal) =>
      boundary(async () =>
        parseResponse(z.array(policyModelSchema), await transport.models(signal)),
      ),
    setModel: (id, zeroRetention) =>
      boundary(async () => {
        await transport.setModel(uuid.parse(id), z.boolean().parse(zeroRetention));
      }),
    people: (signal) =>
      boundary(async () =>
        parseResponse(z.array(policyPersonSchema), await transport.people(signal)),
      ),
    exportPerson: (id) =>
      boundary(async () =>
        JSON.stringify(await transport.exportPerson(personId.parse(id)), null, 2),
      ),
    erasePerson: (id, confirm) =>
      boundary(
        async () =>
          parseResponse(
            erasedSchema,
            await transport.erasePerson(
              personId.parse(id),
              z.string().min(3).max(254).parse(confirm),
            ),
          ).deleted,
      ),
  };
}
