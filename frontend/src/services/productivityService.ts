import { relatedSourceSchema } from '../domain/entities';
import { z } from 'zod';
import {
  personSchema,
  reviewInputSchema,
  reviewSchema,
  requestInputSchema,
  requestSchema,
  requestUpdateSchema,
} from '../domain/productivity';
import type {
  ReviewInput,
  SourceReview,
  RequestInput,
  RequestUpdate,
  KnowledgeRequest,
  WorkspacePerson,
} from '../domain/productivity';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';
export interface ProductivityTransport {
  sourceInfo(id: string, signal?: AbortSignal): Promise<unknown>;
  people(signal?: AbortSignal): Promise<unknown>;
  reviews(signal?: AbortSignal): Promise<unknown>;
  saveReview(input: ReviewInput): Promise<unknown>;
  requests(signal?: AbortSignal): Promise<unknown>;
  createRequest(input: RequestInput): Promise<unknown>;
  updateRequest(input: RequestUpdate): Promise<unknown>;
  deleteRequest?(id: string): Promise<unknown>;
}
export interface ProductivityService {
  sourceInfo(id: string, signal?: AbortSignal): Promise<z.infer<typeof relatedSourceSchema>>;
  people(signal?: AbortSignal): Promise<WorkspacePerson[]>;
  reviews(signal?: AbortSignal): Promise<SourceReview[]>;
  saveReview(input: ReviewInput): Promise<SourceReview>;
  requests(signal?: AbortSignal): Promise<KnowledgeRequest[]>;
  createRequest(input: RequestInput): Promise<KnowledgeRequest>;
  updateRequest(input: RequestUpdate): Promise<KnowledgeRequest>;
  /** Deletes a request for good (administrators only); absent when the server cannot delete requests. */
  deleteRequest?(id: string): Promise<void>;
}
function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ServiceError('validation', parsed.error.issues[0]?.message);
  return parsed.data;
}
async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw normalizeServiceError(error);
  }
}
export function createProductivityService(transport: ProductivityTransport): ProductivityService {
  return {
    sourceInfo: (id, signal) =>
      boundary(async () =>
        parseResponse(relatedSourceSchema, await transport.sourceInfo(id, signal)),
      ),
    people: (signal) =>
      boundary(async () => parseResponse(z.array(personSchema), await transport.people(signal))),
    reviews: (signal) =>
      boundary(async () => parseResponse(z.array(reviewSchema), await transport.reviews(signal))),
    saveReview: (input) =>
      boundary(async () =>
        parseResponse(reviewSchema, await transport.saveReview(validate(reviewInputSchema, input))),
      ),
    requests: (signal) =>
      boundary(async () => parseResponse(z.array(requestSchema), await transport.requests(signal))),
    createRequest: (input) =>
      boundary(async () =>
        parseResponse(
          requestSchema,
          await transport.createRequest(validate(requestInputSchema, input)),
        ),
      ),
    updateRequest: (input) =>
      boundary(async () =>
        parseResponse(
          requestSchema,
          await transport.updateRequest(validate(requestUpdateSchema, input)),
        ),
      ),
    ...(transport.deleteRequest
      ? {
          deleteRequest: (id: string) =>
            boundary(async () => {
              await transport.deleteRequest!(validate(z.string().min(1).max(100), id));
            }),
        }
      : {}),
  };
}
