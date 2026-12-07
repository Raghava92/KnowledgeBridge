import { z } from 'zod';

export const usageRowSchema = z.object({
  operation: z.string().min(1),
  count: z.number().int().nonnegative(),
  estimatedTokens: z.number().int().nonnegative().nullable(),
  estimatedCost: z
    .object({
      amount: z.number().finite().nonnegative(),
      currency: z.string().regex(/^[A-Z]{3}$/),
    })
    .nullable(),
});
const tokensSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER)
  .nullable()
  .default(null);
const requestCostSchema = z
  .object({
    amount: z.number().finite().nonnegative(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    kind: z.enum(['measured', 'estimated']).default('estimated'),
    provenance: z.enum(['provider-receipt', 'official-rate-card', 'illustrative']).optional(),
    pricingSource: z
      .string()
      .url()
      .refine((value) => value.startsWith('https://'), 'Pricing references must use HTTPS.')
      .optional(),
    pricingEffectiveAt: z.string().datetime({ offset: true }).optional(),
    inputAmount: z.number().finite().nonnegative().nullable().default(null),
    outputAmount: z.number().finite().nonnegative().nullable().default(null),
  })
  .nullable()
  .default(null);
export const usageRequestSchema = z
  .object({
    requestId: z.string().min(1).max(200),
    occurredAt: z.string().datetime({ offset: true }),
    operation: z.string().min(1).max(100),
    userId: z.string().min(1).max(200).nullable().optional(),
    userName: z.string().min(1).max(200).nullable().optional(),
    modelId: z.string().min(1).max(200).nullable().default(null),
    modelName: z.string().min(1).max(200).nullable().default(null),
    provider: z.string().min(1).max(100).nullable().default(null),
    execution: z.enum(['provider', 'local', 'unknown']).default('unknown'),
    status: z.enum(['completed', 'failed', 'cancelled']),
    inputTokens: tokensSchema,
    outputTokens: tokensSchema,
    totalTokens: tokensSchema,
    cachedInputTokens: tokensSchema,
    reasoningTokens: tokensSchema,
    latencyMs: z.number().finite().nonnegative().nullable().default(null),
    inferenceMs: z.number().finite().nonnegative().nullable().default(null),
    timeToFirstTokenMs: z.number().finite().nonnegative().nullable().default(null),
    cost: requestCostSchema,
  })
  .superRefine((row, context) => {
    if (
      row.cachedInputTokens !== null &&
      row.inputTokens !== null &&
      row.cachedInputTokens > row.inputTokens
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['cachedInputTokens'],
        message: 'Cached input is a subset of input tokens.',
      });
    if (
      row.reasoningTokens !== null &&
      row.outputTokens !== null &&
      row.reasoningTokens > row.outputTokens
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reasoningTokens'],
        message: 'Reasoning is a subset of output tokens.',
      });
    if (
      row.inputTokens !== null &&
      row.outputTokens !== null &&
      row.totalTokens !== null &&
      row.totalTokens < row.inputTokens + row.outputTokens
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['totalTokens'],
        message:
          'Total tokens cannot be less than input plus output (it may be more: providers bill hidden reasoning in the total).',
      });
  });
export type UsageRequest = z.infer<typeof usageRequestSchema>;
export const usageReportSchema = z.object({
  rows: z.array(usageRowSchema),
  description: z.string().min(1),
  requests: z
    .array(usageRequestSchema)
    .max(10_000)
    .refine(
      (rows) => new Set(rows.map((row) => row.requestId)).size === rows.length,
      'Request IDs must be unique.',
    )
    .optional(),
  generatedAt: z.string().datetime({ offset: true }).optional(),
  truncated: z.boolean().optional(),
  /** When an admin last started analytics afresh; only requests since then are counted. */
  since: z.string().datetime({ offset: true }).optional(),
});
export type UsageReport = z.infer<typeof usageReportSchema>;

export function formatCost(cost: UsageReport['rows'][number]['estimatedCost']): string {
  if (!cost) return 'Not provided';
  const digits =
    cost.amount > 0 && cost.amount < 0.000001
      ? Math.min(12, Math.ceil(-Math.log10(cost.amount)) + 2)
      : 6;
  const amount =
    cost.amount > 0 && cost.amount < 1e-12
      ? cost.amount.toExponential(3)
      : cost.amount.toLocaleString(undefined, { maximumFractionDigits: digits });
  return `${cost.currency} ${amount}`;
}

function csvCell(value: string | number | null): string {
  let text = value === null ? '' : String(value);
  // Spreadsheet applications may execute formulas even inside quoted cells.
  if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function usageRequestsToCsv(rows: readonly UsageRequest[]): string {
  const values: Array<Array<string | number | null>> = [
    [
      'Request ID',
      'Timestamp (ISO)',
      'Operation',
      'Provider',
      'Model ID',
      'Model',
      'Execution',
      'Status',
      'Input tokens',
      'Cached input tokens (subset)',
      'Output tokens',
      'Reasoning tokens (subset)',
      'Total tokens',
      'Latency ms',
      'Inference ms',
      'First token ms',
      'Cost',
      'Currency',
      'Cost basis',
      'Input cost',
      'Output cost',
      'Pricing provenance',
      'Pricing source',
      'Pricing effective at',
    ],
    ...rows.map((row) => [
      row.requestId,
      row.occurredAt,
      row.operation,
      row.provider,
      row.modelId,
      row.modelName,
      row.execution,
      row.status,
      row.inputTokens,
      row.cachedInputTokens,
      row.outputTokens,
      row.reasoningTokens,
      row.totalTokens ??
        (row.inputTokens !== null && row.outputTokens !== null
          ? row.inputTokens + row.outputTokens
          : null),
      row.latencyMs,
      row.inferenceMs,
      row.timeToFirstTokenMs,
      row.cost?.amount ?? null,
      row.cost?.currency ?? null,
      row.cost?.kind ?? null,
      row.cost?.inputAmount ?? null,
      row.cost?.outputAmount ?? null,
      row.cost?.provenance ?? null,
      row.cost?.pricingSource ?? null,
      row.cost?.pricingEffectiveAt ?? null,
    ]),
  ];
  return values.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function usageToCsv(report: UsageReport): string {
  const rows: Array<Array<string | number | null>> = [
    ['Operation', 'Count', 'Estimated tokens', 'Estimated cost', 'Currency', 'Report description'],
    ...report.rows.map((row) => [
      row.operation,
      row.count,
      row.estimatedTokens,
      row.estimatedCost?.amount ?? null,
      row.estimatedCost?.currency ?? null,
      report.description,
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
