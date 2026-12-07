import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';
export const modelReportInputSchema = z.object({
  turnId: z.string().min(1).max(200),
  requestId: z.string().min(1).max(200).optional(),
  modelId: z.string().min(1).max(200).nullable(),
  category: z.enum(['incorrect-answer', 'unsupported-citation', 'outdated-information', 'other']),
  question: z.string().max(20000).optional(),
  response: z.string().max(100000).optional(),
  comment: z.string().trim().min(1).max(2000),
});
export const modelReportSchema = modelReportInputSchema.extend({
  id: z.string().min(1),
  submittedAt: z.string().datetime(),
  submittedBy: z.string().min(1),
  submittedByName: z.string().min(1).max(200).optional(),
  status: z.enum(['open', 'investigating', 'confirmed', 'resolved', 'dismissed']),
  resolution: z.string().max(2000).nullable(),
  reviewedAt: z.string().datetime().optional(),
  reviewedBy: z.string().optional(),
});
export type ModelReport = z.infer<typeof modelReportSchema>;
export type ModelReportInput = z.infer<typeof modelReportInputSchema>;
export interface ModelReportTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  submit(value: ModelReportInput): Promise<unknown>;
  review(
    id: string,
    status: 'investigating' | 'confirmed' | 'resolved' | 'dismissed',
    resolution: string,
  ): Promise<unknown>;
}
export interface ModelReportService {
  list(signal?: AbortSignal): Promise<ModelReport[]>;
  submit(value: ModelReportInput): Promise<ModelReport>;
  review(
    id: string,
    status: 'investigating' | 'confirmed' | 'resolved' | 'dismissed',
    resolution: string,
  ): Promise<ModelReport>;
}
export function createModelReportService(transport: ModelReportTransport): ModelReportService {
  const boundary = async <T>(read: () => Promise<T>): Promise<T> => {
    try {
      return await read();
    } catch (error) {
      throw normalizeServiceError(error);
    }
  };
  return {
    list: (signal) =>
      boundary(async () =>
        parseResponse(z.array(modelReportSchema).max(5000), await transport.list(signal)),
      ),
    submit: (value) =>
      boundary(async () => {
        const input = modelReportInputSchema.parse(value);
        const row = parseResponse(modelReportSchema, await transport.submit(input));
        if (
          row.turnId !== input.turnId ||
          (input.modelId !== null && row.modelId !== input.modelId) ||
          row.status !== 'open' ||
          (input.requestId !== undefined && row.requestId !== input.requestId)
        )
          throw new ServiceError('invalid-response');
        return row;
      }),
    review: (id, status, resolution) =>
      boundary(async () => {
        const input = z
          .object({
            id: z.string().min(1),
            status: z.enum(['investigating', 'confirmed', 'resolved', 'dismissed']),
            resolution: z.string().trim().min(1).max(2000),
          })
          .parse({ id, status, resolution });
        const row = parseResponse(
          modelReportSchema,
          await transport.review(input.id, input.status, input.resolution),
        );
        if (row.id !== input.id || row.status !== input.status)
          throw new ServiceError('invalid-response');
        return row;
      }),
  };
}
