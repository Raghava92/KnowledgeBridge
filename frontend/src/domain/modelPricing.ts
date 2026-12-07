import { z } from 'zod';
const rate = z.number().finite().nonnegative().max(1_000_000);
const reference = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.search;
    } catch {
      return false;
    }
  }, 'Use a public HTTPS rate-card URL without credentials or query parameters.');
export const modelPricingSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('unknown') }),
  z.object({
    mode: z.literal('free'),
    source: reference.optional(),
    effectiveAt: z.string().datetime({ offset: true }).optional(),
  }),
  z.object({
    mode: z.literal('manual'),
    currency: z.string().regex(/^[A-Z]{3}$/),
    inputPerMillion: rate,
    outputPerMillion: rate,
    cachedInputPerMillion: rate.optional(),
    source: reference.optional(),
    effectiveAt: z.string().datetime({ offset: true }).optional(),
  }),
]);
export type ModelPricing = z.infer<typeof modelPricingSchema>;
export function pricingLabel(pricing: ModelPricing | undefined): string {
  if (!pricing || pricing.mode === 'unknown') return 'Price not configured';
  if (pricing.mode === 'free') return 'Free inference (confirmed)';
  return `${pricing.currency} ${pricing.inputPerMillion} input / ${pricing.outputPerMillion} output per 1M tokens`;
}
