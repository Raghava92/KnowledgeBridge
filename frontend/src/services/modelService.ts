import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError } from './errors';
import { modelPricingSchema } from '../domain/modelPricing';
const modelSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1),
  hosting: z.enum(['local', 'api']),
  pricing: modelPricingSchema.optional(),
  isDefault: z.boolean().optional(),
  provider: z.string().optional(),
  icon: z.string().max(70_000).nullish(),
});
const catalogSchema = z
  .array(modelSchema)
  .refine(
    (models) => new Set(models.map((model) => model.id)).size === models.length,
    'Model IDs must be unique.',
  )
  .refine(
    (models) => models.filter((model) => model.isDefault).length <= 1,
    'Only one default model may be returned.',
  );
export type AIModel = z.infer<typeof modelSchema>;
export interface ModelService {
  list(signal?: AbortSignal): Promise<AIModel[]>;
}
export function createModelService(read: (signal?: AbortSignal) => Promise<unknown>): ModelService {
  return {
    list: async (signal) => {
      try {
        return parseResponse(catalogSchema, await read(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
  };
}
